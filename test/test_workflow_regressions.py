import json
import unittest
from contextlib import ExitStack
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock, call, patch

from fastapi.testclient import TestClient
from openai import APIError

import app as application
from agents import web_search_tool
from my_models import chat_model, embed_model
from process import person_web, roundtable_setup, searching


def completion(content="", tool_calls=()):
    message = SimpleNamespace(content=content, tool_calls=tool_calls)
    return SimpleNamespace(choices=[SimpleNamespace(message=message)])


def search_call(call_id, query):
    payload = {
        "id": call_id,
        "type": "function",
        "function": {"name": "web_search", "arguments": json.dumps({"query": query})},
    }
    return SimpleNamespace(model_dump=lambda **_: payload)


class WorkflowRegressionTests(unittest.TestCase):
    def setUp(self):
        stack = ExitStack()
        self.addCleanup(stack.close)
        stack.enter_context(patch.object(application, "initialize_knowledge_base"))
        stack.enter_context(patch.object(application, "API_KEY", "test-key"))
        stack.enter_context(patch.object(web_search_tool, "TAVILY_API_KEY", "test-key"))
        stack.enter_context(patch.object(person_web, "TAVILY_API_KEY", "test-key"))
        self.tavily = stack.enter_context(patch.object(person_web, "TavilyClient")).return_value
        self.tavily.search.return_value = {"results": [
            {"title": "甲老师的公开资料", "url": "https://example.test/teacher", "content": "甲老师的教育贡献"},
        ]}
        self.model = stack.enter_context(patch.object(chat_model, "_client")).chat.completions.create
        self.client = stack.enter_context(TestClient(application.app))

    def test_empty_embedding_returns_controlled_error(self):
        with patch.object(embed_model, "_client") as embedding_client:
            for payload in ({"data": []}, {"data": [{"embedding": []}]}):
                with self.subTest(payload=payload):
                    embedding_client.post.return_value = payload
                    self.assertEqual(self.client.post("/rag", json={"query": "甲老师"}).status_code, 502)
            embedding_client.post.side_effect = APIError("Embedding unavailable", Mock(headers={}), body=None)
            self.assertEqual(self.client.post("/rag", json={"query": "甲老师"}).status_code, 502)
        self.tavily.search.assert_not_called()

    def test_local_answer_does_not_search_when_model_skips_tool(self):
        self.model.return_value = completion("依据本地资料回答")
        with patch.object(application, "search", return_value=["甲老师的本地资料"]):
            response = self.client.post("/rag", json={"query": "甲老师是谁？"})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["web_sources"], [])
        self.assertEqual(self.model.call_args.kwargs["tool_choice"], "auto")
        self.tavily.search.assert_not_called()
        self.model.assert_called_once()

    def test_faculty_intro_finds_a_local_profile_by_school_and_subject(self):
        catalog = Path(application.project_dir, "data", "raw", "复旦大学_名师库.md").read_text(encoding="utf-8")
        profile = next(part for part in catalog.split("\n\n") if part.startswith("【谭其骧："))
        milvus = Mock()
        milvus.query.return_value = [
            {"text": "【甲：复旦大学心理学教授】\n他和历史地理研究人员有过交流。"},
            {"text": profile},
        ]
        self.model.return_value = completion("谭其骧是历史地理学家，曾在复旦大学创办中国历史地理研究室。")
        with patch.object(searching, "get_client", return_value=milvus):
            response = self.client.post("/rag", json={"query": "介绍一位复旦的地理老师", "top_k": 1})
        self.assertEqual(response.status_code, 200)
        self.assertIn("谭其骧", response.json()["answer"])
        self.assertEqual(response.json()["docs"], [profile])
        self.assertIn(profile, self.model.call_args.kwargs["messages"][-1]["content"])
        self.assertEqual(milvus.query.call_args.kwargs["filter"], 'text like "%复旦大学%" and text like "%地理%"')
        milvus.search.assert_not_called()
        self.tavily.search.assert_not_called()

    def test_faculty_intro_without_a_matching_profile_uses_vector_recall(self):
        query = "推荐一位复旦大学的地理教师"
        passage = "乙老师曾在复旦大学讲授地理学。"
        milvus = Mock()
        milvus.query.return_value = [{"text": passage}]
        milvus.search.return_value = [[SimpleNamespace(entity={"text": passage})]]
        with (
            patch.object(searching, "get_client", return_value=milvus),
            patch.object(searching, "get_embedding", return_value=[[0.1]]),
            patch.object(searching, "rerank_documents", return_value=[passage]) as rerank,
        ):
            self.assertEqual(searching.search(query), [passage])
        milvus.query.assert_called_once()
        milvus.search.assert_called_once()
        rerank.assert_called_once_with(query, [passage])

    def test_knowledge_miss_searches_once_and_returns_source_link(self):
        self.model.side_effect = [
            completion(tool_calls=[search_call("a", "甲老师 学术简介")]),
            completion("依据公开资料回答。[网1]"),
        ]
        with patch.object(application, "search", return_value=[]) as search:
            response = self.client.post("/rag", json={"query": "甲老师是谁？"})
        search.assert_called_once_with("甲老师是谁？", top_k=3)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["docs"], [])
        self.assertEqual(response.json()["web_sources"][0]["url"], "https://example.test/teacher")
        self.tavily.search.assert_called_once()
        self.assertEqual(self.tavily.search.call_args.kwargs["query"], "甲老师 学术简介")
        self.assertEqual(self.tavily.search.call_args.kwargs["search_depth"], "basic")
        self.assertIn("tools", self.model.call_args_list[0].kwargs)
        self.assertNotIn("tools", self.model.call_args.kwargs)
        self.assertIn("甲老师的教育贡献", self.model.call_args.kwargs["messages"][-1]["content"])

    def test_insufficient_local_matches_trigger_a_tool_and_are_preserved(self):
        refusals = ["【资料不足】", "本轮资料中没有关于“甲老师”的内容，无法回答。"]
        for refusal in refusals:
            with self.subTest(refusal=refusal):
                self.model.reset_mock()
                self.tavily.search.reset_mock()
                self.model.side_effect = [
                    completion(refusal),
                    completion(tool_calls=[search_call("a", "甲老师")]),
                    completion("结合库内和网页资料回答。[网1]"),
                ]
                passage = "库内仅有甲老师的学科信息。"
                with patch.object(application, "search", return_value=[passage]):
                    response = self.client.post("/rag", json={"query": "介绍甲老师"})
                self.assertEqual(response.status_code, 200)
                self.assertEqual(response.json()["docs"], [passage])
                self.assertEqual(response.json()["web_sources"][0]["url"], "https://example.test/teacher")
                self.tavily.search.assert_called_once()
                messages = self.model.call_args.kwargs["messages"]
                self.assertIn(passage, messages[1]["content"])
                self.assertIn("甲老师的教育贡献", messages[-1]["content"])

    def test_insufficient_web_results_do_not_trigger_a_second_search(self):
        self.model.side_effect = [completion(tool_calls=[search_call("a", "甲老师")]), completion("【资料不足】")]
        with patch.object(application, "search", return_value=["乙老师的本地资料"]):
            response = self.client.post("/rag", json={"query": "介绍甲老师"})
        self.assertEqual(response.status_code, 404)
        self.tavily.search.assert_called_once()

    def test_knowledge_miss_without_search_key_returns_configuration_error(self):
        with (
            patch.object(application, "search", return_value=[]),
            patch.object(person_web, "TAVILY_API_KEY", ""),
            patch.object(web_search_tool, "TAVILY_API_KEY", ""),
        ):
            response = self.client.post("/rag", json={"query": "甲老师是谁？"})
        self.assertEqual(response.status_code, 503)
        self.assertIn("TAVILY_API_KEY", response.json()["detail"])
        self.tavily.search.assert_not_called()
        self.model.assert_not_called()

    def test_roleplay_can_answer_with_no_web_call(self):
        self.model.side_effect = [completion('{"name":"甲老师"}'), completion("我可以依据库内资料回答。")]
        with patch.object(application, "search", return_value=["甲老师的本地资料"]):
            response = self.client.post("/roleplay", json={"query": "介绍甲老师"})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["web_sources"], [])
        self.assertEqual(self.model.call_count, 2)
        self.tavily.search.assert_not_called()

    def test_two_tool_requests_and_voice_retry_use_only_one_search(self):
        self.model.side_effect = [
            completion('{"name":"甲老师"}'),
            completion(tool_calls=[search_call("a", "教学经历"), search_call("b", "代表著作")]),
            completion("甲老师从事教育工作。"),
            completion("我从事教育工作。[网1]"),
        ]
        with patch.object(application, "search", return_value=["甲老师的本地资料"]):
            response = self.client.post("/roleplay", json={"query": "介绍甲老师"})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["web_sources"][0]["title"], "甲老师的公开资料")
        self.tavily.search.assert_called_once()
        self.assertIn("甲老师", self.tavily.search.call_args.kwargs["query"])
        final_request = self.model.call_args.kwargs
        self.assertNotIn("tools", final_request)
        self.assertEqual([m["tool_call_id"] for m in final_request["messages"] if m["role"] == "tool"], ["a", "b"])

    def test_roundtable_reuses_the_prepared_roster_for_both_start_routes(self):
        names = ["甲老师", "乙老师"]
        topic = "课堂教学"
        plans = [
            ({"action": "select", "topic": topic, "names": names},),
            (
                {"action": "recommend", "topic": topic, "count": 2},
                {"guests": [{"name": names[0], "source": 1}, {"name": names[1], "source": 2}]},
            ),
        ]
        passages = [f"【{name}】教学事迹" for name in names]
        for plan in plans:
            with self.subTest(action=plan[0]["action"]):
                with patch.object(roundtable_setup, "call_chat_json", side_effect=plan), patch.object(application, "search", return_value=passages):
                    response = self.client.post("/roundtable/prepare", json={"messages": [{"role": "user", "content": topic}]})
                self.assertEqual(response.status_code, 200)
                plan_id = response.json()["plan_id"]
                self.assertTrue(plan_id)
                self.model.return_value = completion("我想谈一个观点。")
                payload = {"topic": topic, "participants": names, "plan_id": plan_id, "max_rounds": 1}
                with patch.object(application, "search", return_value=[]) as search:
                    standard = self.client.post("/roundtable", json=payload)
                    stream = self.client.post("/roundtable/stream", json=payload)
                    self.assertEqual(search.call_args_list, [call(topic, top_k=3)] * 2)
                self.assertEqual(standard.status_code, 200)
                self.assertEqual(stream.status_code, 200)
                self.assertEqual([ref["text"] for ref in standard.json()["references"]], passages)
                self.assertEqual([json.loads(line)["type"] for line in stream.text.splitlines()], ["references", "round", "summary"])
                self.tavily.search.assert_not_called()

    def test_roundtable_shares_one_web_search_with_speakers_and_moderator(self):
        names = ["甲老师", "乙老师"]
        topic = "课堂教学"
        profiles = ["【甲老师】教学事迹", "【乙老师】教学事迹"]
        topic_passage = "课堂教学案例"

        def retrieve(query, *, top_k):
            return [topic_passage] if query == topic else profiles

        def respond(**request):
            if "tools" in request:
                self.assertIn(topic_passage, request["messages"][-1]["content"])
                return completion(tool_calls=[search_call("a", topic), search_call("b", "教学案例")])
            self.assertIn(topic_passage, request["messages"][-1]["content"])
            self.assertIn("甲老师的教育贡献", request["messages"][-1]["content"])
            return completion("我认为可以参考上述教学经历。[4]")

        self.model.side_effect = respond
        payload = {"topic": topic, "participants": names, "max_rounds": 2}
        for route in ("/roundtable", "/roundtable/stream"):
            with self.subTest(route=route), patch.object(application, "search", side_effect=retrieve) as search:
                self.model.reset_mock()
                self.tavily.search.reset_mock()
                response = self.client.post(route, json=payload)
                self.assertEqual(response.status_code, 200)
                self.assertIn(call(topic, top_k=3), search.call_args_list)
                self.tavily.search.assert_called_once()
                self.assertEqual(sum("tools" in request.kwargs for request in self.model.call_args_list), 1)
                if route.endswith("/stream"):
                    events = [json.loads(line) for line in response.text.splitlines()]
                    self.assertEqual([event["type"] for event in events], ["references", "round", "round", "summary"])
                    references = events[0]["references"]
                else:
                    references = response.json()["references"]
                self.assertEqual(references[-1]["number"], 4)
                self.assertEqual(references[-1]["url"], "https://example.test/teacher")

    def test_roundtable_can_supplement_a_named_guest_missing_from_the_catalog(self):
        names = ["甲老师", "乙老师"]
        topic = "课堂教学"
        intent = {"action": "select", "topic": topic, "names": names}
        with patch.object(roundtable_setup, "call_chat_json", return_value=intent), patch.object(application, "search", return_value=["【乙老师】教学事迹"]):
            plan = self.client.post("/roundtable/prepare", json={"messages": [{"role": "user", "content": topic}]}).json()
            self.assertTrue(plan["ready"])
            self.model.side_effect = [
                completion(tool_calls=[search_call("a", "甲老师 学术身份")]),
                completion("我想分享一个观点。"),
                completion("我认为可以试行。"),
                completion("可以先试行一堂课。"),
            ]
            response = self.client.post("/roundtable", json={"topic": topic, "participants": names, "max_rounds": 1, "plan_id": plan["plan_id"]})
        self.assertEqual(response.status_code, 200)
        self.assertIn("甲老师的教育贡献", response.json()["references"][-1]["text"])
        self.tavily.search.assert_called_once()

    def test_expired_plan_can_still_start_with_a_fresh_lookup(self):
        names = ["甲老师", "乙老师"]
        topic = "课堂教学"
        intent = {"action": "select", "topic": topic, "names": names}
        passages = [f"【{name}】教学事迹" for name in names]
        with patch.object(roundtable_setup, "call_chat_json", return_value=intent), patch.object(application, "search", return_value=passages) as search:
            with patch.object(roundtable_setup, "monotonic", return_value=0):
                plan = self.client.post("/roundtable/prepare", json={"messages": [{"role": "user", "content": topic}]})
            search.reset_mock()
            self.model.return_value = completion("我想谈一个观点。")
            with patch.object(roundtable_setup, "monotonic", return_value=1801):
                result = self.client.post("/roundtable", json={"topic": topic, "participants": names, "plan_id": plan.json()["plan_id"], "max_rounds": 1})
        self.assertEqual(result.status_code, 200)
        self.assertCountEqual([request.args[0] for request in search.call_args_list], [topic, *names])


if __name__ == "__main__":
    unittest.main()
