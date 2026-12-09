from my_models.chat_model import call_chat_model


class BaseAgent:
    """Base class for agents in chatMaster."""

    def __init__(self, system_prompt: str) -> None:
        self._system_prompt = system_prompt

    def chat(self, history_messages: list[dict[str, str]]) -> str:
        return self._complete(self._messages(history_messages))

    def _messages(self, history_messages: list[dict[str, str]]) -> list[dict]:
        return [
            {
                "role": "system",
                "content": self._system_prompt,
            },
            *history_messages,
        ]

    def _complete(self, messages: list[dict]) -> str:
        return call_chat_model(messages)["content"]
