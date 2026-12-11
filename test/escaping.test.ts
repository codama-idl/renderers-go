import { CODAMA_ERROR__RENDERERS__UNSUPPORTED_NODE, isCodamaError } from '@codama/errors';
import {
    AccountNode,
    accountNode,
    argumentValueNode,
    arrayTypeNode,
    booleanValueNode,
    bytesTypeNode,
    CamelCaseString,
    constantPdaSeedNode,
    CountNode,
    definedTypeNode,
    DiscriminatorNode,
    errorNode,
    fieldDiscriminatorNode,
    fixedCountNode,
    fixedSizeTypeNode,
    InstructionAccountNode,
    instructionAccountNode,
    instructionArgumentNode,
    instructionNode,
    InstructionRemainingAccountsNode,
    instructionRemainingAccountsNode,
    Node,
    numberTypeNode,
    numberValueNode,
    pdaNode,
    pdaValueNode,
    programNode,
    publicKeyTypeNode,
    publicKeyValueNode,
    rootNode,
    stringTypeNode,
    stringValueNode,
    structFieldTypeNode,
    structTypeNode,
    TypeNode,
    ValueNode,
} from '@codama/nodes';
import { renderMapContains } from '@codama/renderers-core';
import { visit } from '@codama/visitors-core';
import { describe, expect, test } from 'vitest';

import { getRenderMapVisitor } from '../src';
import { getStringLiteral } from '../src/utils';

const PROGRAM_ID = '11111111111111111111111111111111';
const PAYLOAD = 'func init() { panic("PWNED") }';

function expectContains(renderMap: ReturnType<typeof renderRoot>, path: string, ...values: (RegExp | string)[]) {
    values.forEach(value => expect(renderMapContains(renderMap, path, value), String(value)).toBe(true));
}

function expectNotContains(renderMap: ReturnType<typeof renderRoot>, path: string, ...values: (RegExp | string)[]) {
    values.forEach(value => expect(renderMapContains(renderMap, path, value), String(value)).toBe(false));
}

function renderRoot(program: Partial<Parameters<typeof programNode>[0]>) {
    return visit(rootNode(programNode({ name: 'test', publicKey: PROGRAM_ID, ...program })), getRenderMapVisitor());
}

describe('docs', () => {
    test('it renders every line of multi-line docs as a comment', () => {
        // Given a defined type and a field whose docs contain line breaks followed by code.
        const node = definedTypeNode({
            docs: [`Line one\n${PAYLOAD}\r${PAYLOAD}\r\n${PAYLOAD}\u2028${PAYLOAD}`],
            name: 'rule',
            type: structTypeNode([
                structFieldTypeNode({ docs: [`Count\n${PAYLOAD}`], name: 'count', type: numberTypeNode('u32') }),
            ]),
        });

        // When we render it.
        const renderMap = renderRoot({ definedTypes: [node] });

        // Then every line is a comment and the code never starts a line.
        expectContains(
            renderMap,
            'type_rule.go',
            `// Line one\n// ${PAYLOAD}\n// ${PAYLOAD}\n// ${PAYLOAD}\n// ${PAYLOAD}\ntype Rule struct`,
            `// Count\n// ${PAYLOAD}\n\tCount uint32`,
        );
        expectNotContains(renderMap, 'type_rule.go', new RegExp(`^\\s*${escapeRegExp(PAYLOAD)}`, 'm'));
    });

    test('it replaces characters Go rejects in comments', () => {
        // Given an account whose docs contain a NUL character and a byte order mark.
        const node = accountNode({ docs: ['Null \0 and BOM \uFEFF.'], name: 'counter' });

        // When we render it.
        const renderMap = renderRoot({ accounts: [node] });

        // Then both are replaced with the replacement character.
        expectContains(renderMap, 'account_counter.go', '// Null \uFFFD and BOM \uFFFD.');
    });
});

describe('error messages', () => {
    const message = 'Expected "x" \\ got `value` */\n' + PAYLOAD;

    test('it renders error messages as escaped string literals', () => {
        // Given an error whose message contains quotes, backslashes, backticks, comment terminators and code.
        const node = errorNode({ code: 1, message, name: 'invalidAmount' });

        // When we render it.
        const renderMap = renderRoot({ errors: [node] });

        // Then the message is a single escaped string literal.
        expectContains(
            renderMap,
            'errors.go',
            'return "Expected \\"x\\" \\\\ got `value` */\\nfunc init() { panic(\\"PWNED\\") }"',
        );
    });

    test('it renders every line of error messages as a comment', () => {
        // Given an error whose message contains a line break followed by code.
        const node = errorNode({ code: 1, message, name: 'invalidAmount' });

        // When we render it.
        const renderMap = renderRoot({ errors: [node] });

        // Then every line of the message is a comment above the error constant.
        expectContains(
            renderMap,
            'errors.go',
            `\t// InvalidAmountError - Expected "x" \\ got \`value\` */\n\t// ${PAYLOAD}\n\tInvalidAmountError TestError = 0x1`,
        );
        expectNotContains(renderMap, 'errors.go', new RegExp(`^\\s*${escapeRegExp(PAYLOAD)}`, 'm'));
    });
});

describe('addresses', () => {
    const address = `${PROGRAM_ID}"); var _ = func() int { panic("PWNED") }(); var _ = ("`;
    const literal = `"${PROGRAM_ID}\\"); var _ = func() int { panic(\\"PWNED\\") }(); var _ = (\\""`;

    test('it renders the program address as a string literal', () => {
        // Given a program whose address contains quotes and code.
        // When we render it.
        const renderMap = visit(rootNode(programNode({ name: 'test', publicKey: address })), getRenderMapVisitor());

        // Then the address is an escaped string literal.
        expectContains(renderMap, 'instructions.go', `var ProgramID = ag_solanago.MustPublicKeyFromBase58(${literal})`);
    });

    test('it renders address values as string literals', () => {
        // Given an instruction argument whose omitted default value is an address containing quotes and code.
        const node = instructionNode({
            arguments: [
                instructionArgumentNode({
                    defaultValue: publicKeyValueNode(address),
                    defaultValueStrategy: 'omitted',
                    name: 'authority',
                    type: publicKeyTypeNode(),
                }),
            ],
            name: 'initialize',
        });

        // When we render it.
        const renderMap = renderRoot({ instructions: [node] });

        // Then the address is an escaped string literal.
        expectContains(renderMap, 'instruction_initialize.go', `ag_solanago.MustPublicKeyFromBase58(${literal})`);
    });

    test('it renders PDA program ids as string literals and identifiers', () => {
        // Given a PDA derived under another program whose id contains quotes, line breaks and code.
        const programId = `Other"\n${PAYLOAD}\nvar _ = ("`;
        const node = pdaNode({
            name: 'counter',
            programId,
            seeds: [constantPdaSeedNode(stringTypeNode('utf8'), stringValueNode('counter'))],
        });

        // When we render it.
        const renderMap = renderRoot({ pdas: [node] });

        // Then the program id is an escaped string literal held by a variable named with its letters and digits.
        expectContains(
            renderMap,
            'pdas.go',
            `\tpdaProgramOtherfuncinitpanicPWNEDvar = ag_solanago.MustPublicKeyFromBase58("Other\\"\\nfunc init() { panic(\\"PWNED\\") }\\nvar _ = (\\"")`,
            `// The address is derived under the Other"\n// ${PAYLOAD}\n// var _ = (" program.`,
            'pdaProgramOtherfuncinitpanicPWNEDvar,\n',
        );
        expectNotContains(renderMap, 'pdas.go', new RegExp(`^\\s*${escapeRegExp(PAYLOAD)}`, 'm'));
    });

    test('it gives distinct PDA program ids distinct variables', () => {
        // Given two PDAs derived under programs whose ids only differ by characters other than letters and digits.
        const seeds = [constantPdaSeedNode(stringTypeNode('utf8'), stringValueNode('counter'))];
        const pdas = [
            pdaNode({ name: 'first', programId: 'Other-1', seeds }),
            pdaNode({ name: 'second', programId: 'Other_1', seeds }),
        ];

        // When we render them.
        const renderMap = renderRoot({ pdas });

        // Then each program id gets its own variable.
        expectContains(
            renderMap,
            'pdas.go',
            '\tpdaProgramOther1 = ag_solanago.MustPublicKeyFromBase58("Other-1")',
            '\tpdaProgramOther1_2 = ag_solanago.MustPublicKeyFromBase58("Other_1")',
        );
    });

    test('it renders the docs of PDA helpers used by instructions as comments', () => {
        // Given an instruction whose name contains a line break followed by code, using a PDA.
        const instructionName = `initialize\n${PAYLOAD}`;
        const node = instructionNode({
            accounts: [
                instructionAccountNode({
                    defaultValue: pdaValueNode(
                        pdaNode({
                            name: 'counter',
                            seeds: [constantPdaSeedNode(stringTypeNode('utf8'), stringValueNode('counter'))],
                        }),
                    ),
                    isSigner: false,
                    isWritable: true,
                    name: 'counter',
                }),
            ],
            name: 'initialize',
        });

        // When we render it.
        const renderMap = renderRoot({ instructions: [{ ...node, name: instructionName as CamelCaseString }] });

        // Then the instruction name is commented out.
        expectContains(renderMap, 'pdas.go', `// Used by: initialize\n// ${PAYLOAD}.`);
        expectNotContains(renderMap, 'pdas.go', new RegExp(`^\\s*${escapeRegExp(PAYLOAD)}`, 'm'));
    });
});

describe('string values', () => {
    test('it renders string values as escaped string literals', () => {
        // Given an instruction argument whose omitted default value contains quotes, backslashes and code.
        const node = instructionNode({
            arguments: [
                instructionArgumentNode({
                    defaultValue: stringValueNode(`"); ${PAYLOAD}; ("\\`),
                    defaultValueStrategy: 'omitted',
                    name: 'memo',
                    type: stringTypeNode('utf8'),
                }),
            ],
            name: 'initialize',
        });

        // When we render it.
        const renderMap = renderRoot({ instructions: [node] });

        // Then the value is an escaped string literal.
        expectContains(
            renderMap,
            'instruction_initialize.go',
            'encoder.Encode(string("\\"); func init() { panic(\\"PWNED\\") }; (\\"\\\\"))',
        );
    });

    test('it renders constant seeds as escaped string literals', () => {
        // Given a PDA whose constant seed contains quotes and backslashes.
        const node = pdaNode({
            name: 'counter',
            seeds: [constantPdaSeedNode(stringTypeNode('utf8'), stringValueNode('say "hi" \\'))],
        });

        // When we render it.
        const renderMap = renderRoot({ pdas: [node] });

        // Then the seed is an escaped string literal.
        expectContains(renderMap, 'pdas.go', '[]byte("say \\"hi\\" \\\\"),');
    });

    test.each([
        ['quotes and backslashes', 'a"b\\c', '"a\\"b\\\\c"'],
        ['line breaks and tabs', 'a\nb\r\tc', '"a\\nb\\r\\tc"'],
        ['backticks and comment terminators', '`a` */ //', '"`a` */ //"'],
        ['other control characters', '\0\u0007\u000b\u007f\u0085', '"\\u0000\\a\\v\\u007f\\u0085"'],
        ['line and paragraph separators', '\u2028\u2029', '"\\u2028\\u2029"'],
        ['byte order marks and bidirectional controls', '\uFEFF\u202E', '"\\ufeff\\u202e"'],
        ['lone surrogates', '\uD800a\uDFFF', '"\\ud800a\\udfff"'],
        ['surrogate pairs as they are', '😀', '"😀"'],
        ['printable non-ASCII characters', 'café ✓ 😀', '"café ✓ 😀"'],
        ['private use characters outside the BMP', '\u{F0000}', '"\\U000f0000"'],
    ])('it escapes %s in Go string literals', (_, value, expected) => {
        // Given a string holding the characters.
        // When we render it as a Go string literal.
        const literal = getStringLiteral(value);

        // Then it is escaped as Go expects.
        expect(literal).toBe(expected);
    });
});

describe('rendered attributes', () => {
    test.each([
        ['an account size', () => accountNode({ name: 'counter', size: '1; evil()' as unknown as number })],
        ['an error code', () => errorNode({ code: '1; evil()' as unknown as number, message: 'Oops', name: 'oops' })],
        ['a negative error code', () => errorNode({ code: -1, message: 'Oops', name: 'oops' })],
        [
            'an error code that does not fit in a u32',
            () => errorNode({ code: 0x1_0000_0000, message: 'Oops', name: 'oops' }),
        ],
        ['a fixed count', () => fixedCountNode('1]byte; evil(); var _ [1' as unknown as number)],
        ['a fixed size', () => fixedSizeTypeNode(bytesTypeNode(), '1]byte; evil(); var _ [1' as unknown as number)],
        ['a number format', () => numberTypeNode('u8); evil(); (u8' as 'u8')],
        ['a number value', () => numberValueNode('1); evil(); (1' as unknown as number)],
        ['a boolean value', () => booleanValueNode('true); evil(); (true' as unknown as boolean)],
        ['a field discriminator offset', () => fieldDiscriminatorNode('discriminator', '0, nil); evil(' as never)],
        ['a negative account size', () => accountNode({ name: 'counter', size: -1 })],
        ['a negative fixed count', () => fixedCountNode(-1)],
        ['a negative fixed size', () => fixedSizeTypeNode(bytesTypeNode(), -1)],
        ['a negative field discriminator offset', () => fieldDiscriminatorNode('discriminator', -1)],
        [
            'an account writable flag',
            () =>
                instructionAccountNode({
                    isSigner: false,
                    isWritable: 'false' as unknown as boolean,
                    name: 'authority',
                }),
        ],
        [
            'an account signer flag',
            () =>
                instructionAccountNode({
                    isSigner: 'false' as unknown as boolean,
                    isWritable: false,
                    name: 'authority',
                }),
        ],
        [
            'an account optional flag',
            () =>
                instructionAccountNode({
                    isOptional: 'false' as unknown as boolean,
                    isSigner: false,
                    isWritable: false,
                    name: 'authority',
                }),
        ],
        [
            'a remaining accounts flag',
            () =>
                instructionRemainingAccountsNode(argumentValueNode('extras'), {
                    isWritable: 'false' as unknown as boolean,
                }),
        ],
    ])('it fails on %s that does not hold a value of its type', (_, getInvalidNode) => {
        // Given a program holding a node whose attribute does not match its type, as JSON IDLs may.
        const invalidNode = getInvalidNode();
        const program = getProgramHolding(invalidNode);

        // When we render it.
        let error: unknown;
        try {
            visit(rootNode(program), getRenderMapVisitor());
        } catch (e) {
            error = e;
        }

        // Then rendering fails on that node.
        expect(isCodamaError(error, CODAMA_ERROR__RENDERERS__UNSUPPORTED_NODE)).toBe(true);
        expect(isCodamaError(error, CODAMA_ERROR__RENDERERS__UNSUPPORTED_NODE) && error.context.node).toBe(invalidNode);
    });

    test('it treats attributes set to null as absent', () => {
        // Given an account whose size is null, as JSON IDLs may hold.
        const renderMap = renderRoot({ accounts: [accountNode({ name: 'counter', size: null as unknown as number })] });

        // Then it renders without a size constant rather than failing.
        expectNotContains(renderMap, 'account_counter.go', 'Counter_SIZE');
    });

    test('it renders PDA program ids that are not strings', () => {
        // Given a PDA whose program id is a number, as JSON IDLs may hold.
        const seeds = [constantPdaSeedNode(stringTypeNode('utf8'), stringValueNode('counter'))];
        const pdas = [pdaNode({ name: 'first', programId: 1111 as unknown as string, seeds })];

        // When we render it.
        const renderMap = renderRoot({ pdas });

        // Then its program variable is named after the id rather than failing.
        expectContains(renderMap, 'pdas.go', '\tpdaProgram1111 = ag_solanago.MustPublicKeyFromBase58("1111")');
    });

    test('it renders attributes that hold a value of their type', () => {
        // Given a program holding valid sizes, codes, counts, formats and values.
        const program = programNode({
            accounts: [accountNode({ name: 'counter', size: 8 })],
            definedTypes: [
                definedTypeNode({
                    name: 'buffer',
                    type: structTypeNode([
                        structFieldTypeNode({
                            name: 'items',
                            type: arrayTypeNode(numberTypeNode('u16'), fixedCountNode(4)),
                        }),
                        structFieldTypeNode({ name: 'bytes', type: fixedSizeTypeNode(bytesTypeNode(), 32) }),
                    ]),
                }),
            ],
            errors: [errorNode({ code: 0xffff_ffff, message: 'Oops', name: 'oops' })],
            name: 'test',
            publicKey: PROGRAM_ID,
        });

        // When we render it.
        const renderMap = visit(rootNode(program), getRenderMapVisitor());

        // Then the attributes are rendered as they are.
        expectContains(renderMap, 'account_counter.go', 'const Counter_SIZE = 8');
        expectContains(renderMap, 'type_buffer.go', 'Items [4]uint16', 'Bytes [32]uint8');
        expectContains(renderMap, 'errors.go', 'OopsError TestError = 0xFFFFFFFF');
    });
});

function getProgramHolding(invalidNode: Node) {
    const program = programNode({ name: 'test', publicKey: PROGRAM_ID });
    switch (invalidNode.kind) {
        case 'accountNode':
            return { ...program, accounts: [invalidNode as AccountNode] };
        case 'errorNode':
            return { ...program, errors: [invalidNode] };
        case 'fieldDiscriminatorNode':
            return {
                ...program,
                instructions: [
                    instructionNode({
                        arguments: [
                            instructionArgumentNode({
                                defaultValue: numberValueNode(1),
                                defaultValueStrategy: 'omitted',
                                name: 'discriminator',
                                type: numberTypeNode('u8'),
                            }),
                        ],
                        discriminators: [invalidNode as DiscriminatorNode],
                        name: 'initialize',
                    }),
                ],
            };
        case 'numberValueNode':
        case 'booleanValueNode':
            return {
                ...program,
                instructions: [
                    instructionNode({
                        arguments: [
                            instructionArgumentNode({
                                defaultValue: invalidNode as ValueNode,
                                defaultValueStrategy: 'omitted',
                                name: 'value',
                                type: numberTypeNode('u8'),
                            }),
                        ],
                        name: 'initialize',
                    }),
                ],
            };
        case 'fixedCountNode':
            return getProgramHolding(arrayTypeNode(numberTypeNode('u8'), invalidNode as CountNode));
        case 'instructionAccountNode':
            return {
                ...program,
                instructions: [
                    instructionNode({ accounts: [invalidNode as InstructionAccountNode], name: 'initialize' }),
                ],
            };
        case 'instructionRemainingAccountsNode':
            return {
                ...program,
                instructions: [
                    instructionNode({
                        name: 'initialize',
                        remainingAccounts: [invalidNode as InstructionRemainingAccountsNode],
                    }),
                ],
            };
        default:
            return {
                ...program,
                definedTypes: [
                    definedTypeNode({
                        name: 'holder',
                        type: structTypeNode([structFieldTypeNode({ name: 'value', type: invalidNode as TypeNode })]),
                    }),
                ],
            };
    }
}

function escapeRegExp(value: string): string {
    return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
