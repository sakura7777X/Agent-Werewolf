// 极简模板：{{变量}} 与 {{#条件}}…{{/条件}}。
export type Vars = Record<string, string | number | boolean>;

export function fill(template: string, vars: Vars): string {
  return template
    .replace(/\{\{#(\w+)\}\}([\s\S]*?)\{\{\/\1\}\}/g, (_, key: string, body: string) => (vars[key] ? body : ''))
    .replace(/\{\{(\w+)\}\}/g, (_, key: string) => {
      const value = vars[key];
      if (value === undefined) throw new Error(`模板变量 ${key} 没有值`);
      return String(value);
    });
}
