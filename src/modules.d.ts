// wrangler 按 wrangler.jsonc 里的 rules 把 .py 文件当作文本打包进来
declare module '*.py' {
  const source: string;
  export default source;
}
