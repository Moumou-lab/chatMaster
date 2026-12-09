const markdown = window.markdownit({ html: false, breaks: true });
markdown.validateLink = (url) => /^https?:\/\//i.test(url);

markdown.renderer.rules.link_open = (tokens, index, options, _env, renderer) => {
  const token = tokens[index];
  token.attrSet("target", "_blank");
  token.attrSet("rel", "noopener noreferrer");
  return renderer.renderToken(tokens, index, options);
};
markdown.renderer.rules.image = (tokens, index, options, env, renderer) => {
  const alt = renderer.renderInlineAsText(tokens[index].children, options, env);
  return markdown.utils.escapeHtml(alt);
};
markdown.renderer.rules.table_open = () => '<div class="markdown-table"><table>\n';
markdown.renderer.rules.table_close = () => '</table></div>\n';

function renderMarkdown(container, text, createCitation) {
  const template = document.createElement("template");
  template.innerHTML = markdown.render(text);
  if (createCitation) {
    const walker = document.createTreeWalker(template.content, NodeFilter.SHOW_TEXT);
    const citeable = [];
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!node.parentElement?.closest("a, code, pre")) citeable.push(node);
    }
    for (const node of citeable) {
      const replacement = document.createDocumentFragment();
      let offset = 0;
      for (const match of node.data.matchAll(/\[(\d+)\]/g)) {
        const link = createCitation(match[1]);
        if (!link) continue;
        replacement.append(node.data.slice(offset, match.index), link);
        offset = match.index + match[0].length;
      }
      if (offset) {
        replacement.append(node.data.slice(offset));
        node.replaceWith(replacement);
      }
    }
  }
  container.classList.add("markdown-body");
  container.replaceChildren(template.content);
}
