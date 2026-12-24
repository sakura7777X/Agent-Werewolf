// 把我们自己写的简单 Markdown（标题、列表、代码块、段落）变成网页。不是通用解析器。

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const STYLE = `
body{margin:0;background:#0b0d14;color:#d9dce6;font:16px/1.75 system-ui,-apple-system,"PingFang SC","Microsoft YaHei",sans-serif}
main{max-width:46rem;margin:0 auto;padding:2rem 1.25rem 4rem}
h1{font-size:1.6rem;line-height:1.3;color:#fff}h2{font-size:1.15rem;margin-top:2rem;color:#fff}
pre{background:#151926;border:1px solid #262c3f;border-radius:.6rem;padding:.8rem 1rem;overflow-x:auto;font-size:.875rem;line-height:1.6}
ul,ol{padding-left:1.4rem}li{margin:.25rem 0}p,li{overflow-wrap:anywhere}`;

export function markdownPage(markdown: string, title: string): string {
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${escapeHtml(title)}</title><style>${STYLE}</style></head><body><main>${render(markdown)}</main></body></html>`;
}

function render(markdown: string): string {
  const out: string[] = [];
  const lines = markdown.split('\n');
  for (let i = 0; i < lines.length;) {
    const line = lines[i] as string;
    const heading = /^(#{1,3}) (.*)$/.exec(line);
    if (heading) {
      const level = (heading[1] as string).length;
      out.push(`<h${level}>${escapeHtml(heading[2] as string)}</h${level}>`);
      i += 1;
    } else if (/^ {4,}\S/.test(line)) {
      const block = takeWhile(lines, i, (x) => /^ {4,}/.test(x));
      out.push(`<pre>${escapeHtml(dedent(block).join('\n'))}</pre>`);
      i += block.length;
    } else if (/^- /.test(line) || /^\d+\. /.test(line)) {
      const pattern = line.startsWith('- ') ? /^- / : /^\d+\. /;
      const items = takeWhile(lines, i, (x) => pattern.test(x));
      const tag = line.startsWith('- ') ? 'ul' : 'ol';
      out.push(`<${tag}>${items.map((x) => `<li>${escapeHtml(x.replace(pattern, ''))}</li>`).join('')}</${tag}>`);
      i += items.length;
    } else {
      if (line.trim()) out.push(`<p>${escapeHtml(line)}</p>`);
      i += 1;
    }
  }
  return out.join('\n');
}

function takeWhile(lines: string[], start: number, ok: (line: string) => boolean): string[] {
  let end = start;
  while (end < lines.length && ok(lines[end] as string)) end += 1;
  return lines.slice(start, end);
}

function dedent(block: string[]): string[] {
  const indent = Math.min(...block.map((x) => /^ */.exec(x)?.[0].length ?? 0));
  return block.map((x) => x.slice(indent));
}
