import { CODAMA_ERROR__RENDERERS__UNSUPPORTED_NODE, isCodamaError } from '@codama/errors';
import { renderMapContains } from '@codama/fragments';
import {
    AccountNode,
    accountNode,
    arrayTypeNode,
    booleanValueNode,
    bytesTypeNode,
    constantPdaSeedNode,
    CountNode,
    DecimalString,
    definedTypeNode,
    DiscriminatorNode,
    ErrorNode,
    errorNode,
    fieldDiscriminatorNode,
    fixedCountNode,
    fixedSizeTransformNode,
    floatTypeNode,
    floatValueNode,
    IdentifierString,
    InstructionAccountNode,
    instructionAccountNode,
    instructionNode,
    InstructionRemainingAccountsNode,
    instructionRemainingAccountsNode,
    IntegerString,
    integerTypeNode,
    integerValueNode,
    Node,
    pdaNode,
    pdaValueNode,
    programNode,
    publicKeyTypeNode,
    publicKeyValueNode,
    rootNode,
    stringTypeNode,
    stringValueNode,
    structFieldTypeNode,
    StructTypeNode,
    structTypeNode,
    textNode,
    TransformNode,
    TypeNode,
    ValueNode,
} from '@codama/nodes';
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
    return visit(
        rootNode(programNode({ identifier: 'test', publicKey: PROGRAM_ID, ...program })),
        getRenderMapVisitor(),
    );
}

describe('docs', () => {
    test('it renders every line of multi-line docs as a comment', () => {
        // Given a defined type and a field whose docs contain line breaks followed by code.
        const node = definedTypeNode({
            docs: textNode({ content: `Line one\n${PAYLOAD}\r${PAYLOAD}\r\n${PAYLOAD}\u2028${PAYLOAD}` }),
            identifier: 'rule',
            type: structTypeNode([
                structFieldTypeNode({ docs: `Count\n${PAYLOAD}`, identifier: 'count', type: integerTypeNode('u32') }),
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
        const node = accountNode({ docs: 'Null \0 and BOM \uFEFF.', identifier: 'counter' });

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
        const node = errorNode({ code: 1, identifier: 'invalidAmount', message });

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
        const node = errorNode({ code: 1, identifier: 'invalidAmount', message });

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
        const renderMap = visit(
            rootNode(programNode({ identifier: 'test', publicKey: address })),
            getRenderMapVisitor(),
        );

        // Then the address is an escaped string literal.
        expectContains(renderMap, 'instructions.go', `var ProgramID = ag_solanago.MustPublicKeyFromBase58(${literal})`);
    });

    test('it renders address values as string literals', () => {
        // Given an instruction argument whose omitted default value is an address containing quotes and code.
        const node = instructionNode({
            data: structTypeNode([
                structFieldTypeNode({
                    defaultValue: publicKeyValueNode(address),
                    defaultValueStrategy: 'omitted',
                    identifier: 'authority',
                    type: publicKeyTypeNode(),
                }),
            ]),
            identifier: 'initialize',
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
            identifier: 'counter',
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
            pdaNode({ identifier: 'first', programId: 'Other-1', seeds }),
            pdaNode({ identifier: 'second', programId: 'Other_1', seeds }),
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
                            identifier: 'counter',
                            seeds: [constantPdaSeedNode(stringTypeNode('utf8'), stringValueNode('counter'))],
                        }),
                    ),
                    identifier: 'counter',
                    isSigner: false,
                    isWritable: true,
                }),
            ],
            identifier: 'initialize',
        });

        // When we render it.
        const renderMap = renderRoot({
            instructions: [{ ...node, identifier: instructionName as IdentifierString }],
        });

        // Then the instruction name is commented out.
        expectContains(renderMap, 'pdas.go', `// Used by: initialize\n// ${PAYLOAD}.`);
        expectNotContains(renderMap, 'pdas.go', new RegExp(`^\\s*${escapeRegExp(PAYLOAD)}`, 'm'));
    });
});

describe('string values', () => {
    test('it renders string values as escaped string literals', () => {
        // Given an instruction argument whose omitted default value contains quotes, backslashes and code.
        const node = instructionNode({
            data: structTypeNode([
                structFieldTypeNode({
                    defaultValue: stringValueNode(`"); ${PAYLOAD}; ("\\`),
                    defaultValueStrategy: 'omitted',
                    identifier: 'memo',
                    type: stringTypeNode('utf8'),
                }),
            ]),
            identifier: 'initialize',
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
            identifier: 'counter',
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
        ['an account size', () => accountNode({ identifier: 'counter', size: '1; evil()' as unknown as number })],
        [
            'an error code',
            () => errorNode({ code: '1; evil()' as unknown as number, identifier: 'oops', message: 'Oops' }),
        ],
        ['a negative error code', () => errorNode({ code: -1, identifier: 'oops', message: 'Oops' })],
        [
            'an error code that does not fit in a u32',
            () => errorNode({ code: 0x1_0000_0000, identifier: 'oops', message: 'Oops' }),
        ],
        ['a fixed count', () => fixedCountNode('1]byte; evil(); var _ [1' as unknown as number)],
        ['a fixed size', () => fixedSizeTransformNode('1]byte; evil(); var _ [1' as unknown as number)],
        ['an integer format', () => integerTypeNode('u8); evil(); (u8' as 'u8')],
        ['a float format', () => floatTypeNode('f32); evil(); (f32' as 'f32')],
        ['an integer value', () => ({ ...integerValueNode('1'), value: '1); evil(); (1' as IntegerString })],
        ['a float value', () => ({ ...floatValueNode('1'), value: '1); evil(); (1' as DecimalString })],
        ['a float value that is not a number', () => floatValueNode('NaN')],
        ['a boolean value', () => booleanValueNode('true); evil(); (true' as unknown as boolean)],
        [
            'a field discriminator offset',
            () => fieldDiscriminatorNode('discriminator', { offset: '0, nil); evil(' as unknown as number }),
        ],
        [
            'an account writable flag',
            () =>
                instructionAccountNode({
                    identifier: 'authority',
                    isSigner: false,
                    isWritable: 'false' as unknown as boolean,
                }),
        ],
        [
            'an account signer flag',
            () =>
                instructionAccountNode({
                    identifier: 'authority',
                    isSigner: 'false' as unknown as boolean,
                    isWritable: false,
                }),
        ],
        [
            'an account optional flag',
            () =>
                instructionAccountNode({
                    identifier: 'authority',
                    isOptional: 'false' as unknown as boolean,
                    isSigner: false,
                    isWritable: false,
                }),
        ],
        [
            'a remaining accounts flag',
            () => instructionRemainingAccountsNode('extras', { isWritable: 'false' as unknown as boolean }),
        ],
    ])('it fails on %s that does not hold a value of its type', (_, getInvalidNode) => {
        // Given a program holding a node whose attribute does not match its type, as JSON IDLs may.
        const invalidNode: Node = getInvalidNode();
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
        expect(isCodamaError(error, CODAMA_ERROR__RENDERERS__UNSUPPORTED_NODE) && error.context.path.slice(-1)[0]).toBe(
            invalidNode,
        );
    });

    test('it treats attributes set to null as absent', () => {
        // Given an account whose size is null, as JSON IDLs may hold.
        const renderMap = renderRoot({
            accounts: [accountNode({ identifier: 'counter', size: null as unknown as number })],
        });

        // Then it renders without a size constant rather than failing.
        expectNotContains(renderMap, 'account_counter.go', 'Counter_SIZE');
    });

    test('it renders PDA program ids that are not strings', () => {
        // Given a PDA whose program id is a number, as JSON IDLs may hold.
        const seeds = [constantPdaSeedNode(stringTypeNode('utf8'), stringValueNode('counter'))];
        const pdas = [pdaNode({ identifier: 'first', programId: 1111 as unknown as string, seeds })];

        // When we render it.
        const renderMap = renderRoot({ pdas });

        // Then its program variable is named after the id rather than failing.
        expectContains(renderMap, 'pdas.go', '\tpdaProgram1111 = ag_solanago.MustPublicKeyFromBase58("1111")');
    });

    test('it renders attributes that hold a value of their type', () => {
        // Given a program holding valid sizes, codes, counts, formats and values.
        const program = programNode({
            accounts: [accountNode({ identifier: 'counter', size: 8 })],
            definedTypes: [
                definedTypeNode({
                    identifier: 'buffer',
                    type: structTypeNode([
                        structFieldTypeNode({
                            identifier: 'items',
                            type: arrayTypeNode(integerTypeNode('u16'), fixedCountNode(4)),
                        }),
                        structFieldTypeNode({
                            identifier: 'bytes',
                            type: bytesTypeNode({ transforms: [fixedSizeTransformNode(32)] }),
                        }),
                    ]),
                }),
            ],
            errors: [errorNode({ code: 0xffff_ffff, identifier: 'oops', message: 'Oops' })],
            identifier: 'test',
            instructions: [
                instructionNode({
                    data: structTypeNode([
                        structFieldTypeNode({
                            defaultValue: integerValueNode('-42'),
                            defaultValueStrategy: 'omitted',
                            identifier: 'delta',
                            type: integerTypeNode('i64'),
                        }),
                        structFieldTypeNode({
                            defaultValue: floatValueNode('-1.5'),
                            defaultValueStrategy: 'omitted',
                            identifier: 'ratio',
                            type: floatTypeNode('f64'),
                        }),
                    ]),
                    identifier: 'initialize',
                }),
            ],
            publicKey: PROGRAM_ID,
        });

        // When we render it.
        const renderMap = visit(rootNode(program), getRenderMapVisitor());

        // Then the attributes are rendered as they are.
        expectContains(renderMap, 'account_counter.go', 'const Counter_SIZE = 8');
        expectContains(renderMap, 'type_buffer.go', 'Items [4]uint16', 'Bytes [32]uint8');
        expectContains(renderMap, 'errors.go', 'OopsError TestError = 0xFFFFFFFF');
        expectContains(renderMap, 'instruction_initialize.go', 'int64(-42)', 'float64(-1.5)');
    });
});

function getProgramHolding(invalidNode: Node) {
    const program = programNode({ identifier: 'test', publicKey: PROGRAM_ID });
    const holdingInstruction = (data: TypeNode, discriminators?: DiscriminatorNode[]) =>
        instructionNode({ data: data as StructTypeNode, discriminators, identifier: 'initialize' });
    switch (invalidNode.kind) {
        case 'accountNode':
            return { ...program, accounts: [invalidNode as AccountNode] };
        case 'errorNode':
            return { ...program, errors: [invalidNode as ErrorNode] };
        case 'fieldDiscriminatorNode':
            return {
                ...program,
                instructions: [
                    holdingInstruction(
                        structTypeNode([
                            structFieldTypeNode({
                                defaultValue: integerValueNode('1'),
                                defaultValueStrategy: 'omitted',
                                identifier: 'discriminator',
                                type: integerTypeNode('u8'),
                            }),
                        ]),
                        [invalidNode as DiscriminatorNode],
                    ),
                ],
            };
        case 'integerValueNode':
        case 'floatValueNode':
        case 'booleanValueNode':
            return {
                ...program,
                instructions: [
                    holdingInstruction(
                        structTypeNode([
                            structFieldTypeNode({
                                defaultValue: invalidNode as ValueNode,
                                defaultValueStrategy: 'omitted',
                                identifier: 'value',
                                type: integerTypeNode('u8'),
                            }),
                        ]),
                    ),
                ],
            };
        case 'fixedCountNode':
            return getProgramHolding(arrayTypeNode(integerTypeNode('u8'), invalidNode as CountNode));
        case 'fixedSizeTransformNode':
            return getProgramHolding(bytesTypeNode({ transforms: [invalidNode as TransformNode] }));
        case 'instructionAccountNode':
            return {
                ...program,
                instructions: [
                    instructionNode({ accounts: [invalidNode as InstructionAccountNode], identifier: 'initialize' }),
                ],
            };
        case 'instructionRemainingAccountsNode':
            return {
                ...program,
                instructions: [
                    instructionNode({
                        identifier: 'initialize',
                        remainingAccounts: [invalidNode as InstructionRemainingAccountsNode],
                    }),
                ],
            };
        default:
            return {
                ...program,
                definedTypes: [
                    definedTypeNode({
                        identifier: 'holder',
                        type: structTypeNode([
                            structFieldTypeNode({ identifier: 'value', type: invalidNode as TypeNode }),
                        ]),
                    }),
                ],
            };
    }
}

function escapeRegExp(value: string): string {
    return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
