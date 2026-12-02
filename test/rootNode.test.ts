import { CODAMA_ERROR__RENDERERS__UNSUPPORTED_NODE, CODAMA_ERROR__VERSION_MISMATCH, CodamaError } from '@codama/errors';
import { getFromRenderMap } from '@codama/fragments';
import {
    accountNode,
    CODAMA_VERSION,
    definedTypeLinkNode,
    injectedValueNode,
    instructionNode,
    integerTypeNode,
    programNode,
    rootNode,
    sizePrefixTransformNode,
    stringTypeNode,
    structFieldTypeNode,
    structTypeNode,
    textNode,
} from '@codama/nodes';
import { visit } from '@codama/visitors-core';
import { expect, test } from 'vitest';

import { getRenderMapVisitor } from '../src';

const PUBLIC_KEY = '11111111111111111111111111111111';

function render(program: Partial<Parameters<typeof programNode>[0]>) {
    return visit(
        rootNode(programNode({ identifier: 'myProgram', publicKey: PUBLIC_KEY, ...program })),
        getRenderMapVisitor(),
    );
}

test('it rejects root nodes of another major version', () => {
    // Given a root node of the Codama v1 standard.
    const node = {
        ...rootNode(programNode({ identifier: 'myProgram', publicKey: PUBLIC_KEY })),
        version: '1.3.0' as const,
    };

    // Then rendering it fails with a version mismatch.
    expect(() => visit(node as never, getRenderMapVisitor())).toThrow(
        new CodamaError(CODAMA_ERROR__VERSION_MISMATCH, { codamaVersion: CODAMA_VERSION, rootVersion: '1.3.0' }),
    );
});

test('it rejects instruction data that links to a defined type', () => {
    // Given an instruction whose data links to a defined type.
    const data = definedTypeLinkNode('transferArgs');
    const instruction = instructionNode({ data, identifier: 'transfer' });

    // Then rendering it fails, since only struct data is supported.
    expect(() => render({ instructions: [instruction] })).toThrow(
        new CodamaError(CODAMA_ERROR__RENDERERS__UNSUPPORTED_NODE, { path: [instruction, data] }),
    );
});

test('it rejects account data that is not a struct', () => {
    // Given an account whose data links to a defined type.
    const data = definedTypeLinkNode('counterData');
    const account = accountNode({ data, identifier: 'counter' });

    // Then rendering it fails, since only struct data is supported.
    expect(() => render({ accounts: [account] })).toThrow(
        new CodamaError(CODAMA_ERROR__RENDERERS__UNSUPPORTED_NODE, { path: [account, data] }),
    );
});

test('it treats injected default values as having no default', () => {
    // Given an instruction whose bump argument defaults to a value injected from the instruction context,
    // as `codama upgrade` produces for v1 defaults such as `accountBumpValueNode`.
    const renderMap = render({
        instructions: [
            instructionNode({
                data: structTypeNode([
                    structFieldTypeNode({
                        defaultValue: injectedValueNode({ key: 'bump' }),
                        identifier: 'bump',
                        type: integerTypeNode('u8'),
                    }),
                ]),
                identifier: 'createVault',
            }),
        ],
    });

    // Then the bump has a setter, as any argument without a default.
    expect(getFromRenderMap(renderMap, 'instruction_create_vault.go').content).toContain(
        'func (inst *CreateVault) SetBump(',
    );
});

test('it encodes size-prefixed strings with their prefix rather than as remainder strings', () => {
    // Given an account with a size-prefixed string field.
    const renderMap = render({
        accounts: [
            accountNode({
                data: structTypeNode([
                    structFieldTypeNode({
                        identifier: 'label',
                        type: stringTypeNode('utf8', { transforms: [sizePrefixTransformNode(integerTypeNode('u32'))] }),
                    }),
                ]),
                identifier: 'profile',
            }),
        ],
    });

    // Then the field is encoded with its prefix, not written raw as a trailing string.
    const content = getFromRenderMap(renderMap, 'account_profile.go').content;
    expect(content).toContain('encoder.Encode(obj.Label)');
    expect(content).not.toContain('encoder.WriteBytes([]byte(obj.Label), false)');
});

test('it renders names and docs of the Codama v2 standard', () => {
    // Given a snake_case account documented with a text node.
    const renderMap = render({
        accounts: [
            accountNode({
                data: structTypeNode([
                    structFieldTypeNode({ identifier: 'total_supply', type: integerTypeNode('u64') }),
                ]),
                docs: textNode({ content: 'A token mint.\nHolds the supply.' }),
                identifier: 'token_mint',
            }),
        ],
    });

    // Then names are cased and docs are split into lines.
    const content = getFromRenderMap(renderMap, 'account_token_mint.go').content;
    expect(content).toContain('// A token mint.\n// Holds the supply.');
    expect(content).toContain('type TokenMint struct');
    expect(content).toContain('TotalSupply uint64');
});
