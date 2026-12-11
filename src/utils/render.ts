import { dirname as pathDirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { camelCase, kebabCase, pascalCase, snakeCase, titleCase } from '@codama/fragments/casing';
import { getTextNodeContent, TextNode } from '@codama/nodes';
import nunjucks, { ConfigureOptions as NunJucksOptions } from 'nunjucks';

/**
 * Splits docs, either the `string | TextNode` docs of a v2 node or a list of lines, into lines,
 * so that lines cannot end the `//` comment they are rendered in. Characters the Go compiler
 * rejects anywhere in a source file, i.e. NUL and byte order marks, are replaced with U+FFFD.
 */
export function getDocLines(docs: string[] | TextNode | string | undefined): string[] {
    if (!docs) return [];
    const items = Array.isArray(docs) ? docs : [getTextNodeContent(docs)].filter(content => content !== '');
    return items.flatMap(item =>
        String(item)
            .replace(/\r?\n$/, '')
            .split(/\r\n|[\n\r\u2028\u2029]/)
            .map(line => line.replace(/[\0\uFEFF]/g, '\uFFFD')),
    );
}

export function goDocComment(docs: string[] | TextNode | string | undefined, _name?: string): string {
    const lines = getDocLines(docs).map(doc => `// ${doc}`);
    if (lines.length <= 0) return '';
    return `${lines.join('\n')}\n`;
}

/**
 * Renders a string as a Go interpreted string literal, so that values from the IDL, e.g.
 * addresses or messages, cannot end the literal. Quotes and backslashes are escaped, and
 * characters that are not printable, e.g. line breaks or byte order marks, are written as
 * escape sequences. Lone surrogates, which have no UTF-8 encoding, are escaped as
 * `\ud800`-style escapes that the Go compiler rejects, rather than being silently replaced.
 *
 * Unlike `JSON.stringify`, this never writes raw byte order marks, which Go rejects
 * within a file.
 *
 * @example
 * ```ts
 * getStringLiteral('Say "hi"\n'); // "Say \"hi\"\n"
 * ```
 */
export function getStringLiteral(value: string): string {
    return `"${Array.from(String(value), getEscapedCharacter).join('')}"`;
}

const GO_SHORT_ESCAPES: Record<string, string> = {
    '\u0007': '\\a',
    '\b': '\\b',
    '\t': '\\t',
    '\n': '\\n',
    '\u000b': '\\v',
    '\f': '\\f',
    '\r': '\\r',
    '"': '\\"',
    '\\': '\\\\',
};

function getEscapedCharacter(character: string): string {
    const shortEscape = GO_SHORT_ESCAPES[character];
    if (shortEscape) return shortEscape;
    // Printable characters, i.e. letters, marks, numbers, punctuation, symbols and the ASCII
    // space, are written as they are. Control, format, surrogate, private use and unassigned
    // characters as well as other separators are escaped, much as Go's strconv.Quote does.
    if (character === ' ' || /^[\p{L}\p{M}\p{N}\p{P}\p{S}]$/u.test(character)) return character;
    const codePoint = character.codePointAt(0)!;
    // Lone surrogates have no Go representation, so their escapes are kept for the Go compiler
    // to reject, rather than being silently replaced.
    return codePoint <= 0xffff
        ? `\\u${codePoint.toString(16).padStart(4, '0')}`
        : `\\U${codePoint.toString(16).padStart(8, '0')}`;
}

export const render = (template: string, context?: object, options?: NunJucksOptions): string => {
    // @ts-expect-error import.meta will be used in the right environment.
    const dirname = __ESM__ ? pathDirname(fileURLToPath(import.meta.url)) : __dirname;
    const templates = __TEST__ ? join(dirname, '..', '..', 'public', 'templates') : join(dirname, 'templates'); // Path to templates from bundled output file.
    const env = nunjucks.configure(templates, { autoescape: false, trimBlocks: true, ...options });
    env.addFilter('pascalCase', pascalCase);
    env.addFilter('camelCase', camelCase);
    env.addFilter('snakeCase', snakeCase);
    env.addFilter('kebabCase', kebabCase);
    env.addFilter('titleCase', titleCase);
    env.addFilter('upper', (str: string) => str.toUpperCase());
    env.addFilter('goDocComment', (docs: string[] | TextNode | string | undefined) => goDocComment(docs));
    env.addFilter('docLines', getDocLines);
    env.addFilter('stringLiteral', (value: string) => getStringLiteral(value));
    env.addFilter('text', (value: TextNode | string) => getTextNodeContent(value));
    return env.render(template, context);
};
