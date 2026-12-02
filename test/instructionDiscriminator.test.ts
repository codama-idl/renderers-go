import {
    accountNode,
    arrayValueNode,
    bytesTypeNode,
    bytesValueNode,
    constantDiscriminatorNode,
    constantValueNode,
    fieldDiscriminatorNode,
    fixedSizeTransformNode,
    floatTypeNode,
    instructionNode,
    integerTypeNode,
    integerValueNode,
    structFieldTypeNode,
    structTypeNode,
} from '@codama/nodes';
import { describe, expect, it } from 'vitest';

import { getAccountDiscriminator, getDiscriminatorBytes, getInstructionDiscriminator } from '../src/utils';

const ANCHOR_BYTES = [229, 23, 203, 151, 122, 227, 173, 42];

const anchorDiscriminatorArg = (name = 'discriminator') =>
    structFieldTypeNode({
        defaultValue: bytesValueNode('base16', 'e517cb977ae3ad2a'),
        defaultValueStrategy: 'omitted',
        identifier: name,
        type: bytesTypeNode({ transforms: [fixedSizeTransformNode(8)] }),
    });

const amountArg = structFieldTypeNode({ identifier: 'amount', type: integerTypeNode('u64') });

describe('getDiscriminatorBytes', () => {
    it('decodes bytes values', () => {
        expect(getDiscriminatorBytes(bytesTypeNode(), bytesValueNode('base16', 'e517cb977ae3ad2a'))).toEqual(
            ANCHOR_BYTES,
        );
        expect(getDiscriminatorBytes(bytesTypeNode(), bytesValueNode('utf8', 'ab'))).toEqual([97, 98]);
    });

    it('serializes numbers little-endian at the width of their type', () => {
        expect(getDiscriminatorBytes(integerTypeNode('u8'), integerValueNode('7'))).toEqual([7]);
        expect(getDiscriminatorBytes(integerTypeNode('u16'), integerValueNode('258'))).toEqual([2, 1]);
        expect(getDiscriminatorBytes(integerTypeNode('u32'), integerValueNode('2'))).toEqual([2, 0, 0, 0]);
        expect(getDiscriminatorBytes(integerTypeNode('u64'), integerValueNode('1'))).toEqual([1, 0, 0, 0, 0, 0, 0, 0]);
        expect(getDiscriminatorBytes(integerTypeNode('u32', { endian: 'be' }), integerValueNode('2'))).toEqual([
            0, 0, 0, 2,
        ]);
        expect(getDiscriminatorBytes(integerTypeNode('i8'), integerValueNode('-1'))).toEqual([255]);
        expect(
            getDiscriminatorBytes(
                integerTypeNode('u32', { transforms: [fixedSizeTransformNode(4)] }),
                integerValueNode('42'),
            ),
        ).toEqual([42, 0, 0, 0]);
    });

    it('accepts arrays of byte-sized numbers', () => {
        expect(
            getDiscriminatorBytes(bytesTypeNode(), arrayValueNode([integerValueNode('1'), integerValueNode('255')])),
        ).toEqual([1, 255]);
        expect(getDiscriminatorBytes(bytesTypeNode(), arrayValueNode([integerValueNode('256')]))).toBeNull();
    });

    it('rejects values without a fixed wire representation', () => {
        expect(getDiscriminatorBytes(floatTypeNode('f32'), integerValueNode('1'))).toBeNull();
        expect(getDiscriminatorBytes(bytesTypeNode(), integerValueNode('1'))).toBeNull();
    });
});

describe('getInstructionDiscriminator', () => {
    it('returns a leading field discriminator', () => {
        const node = instructionNode({
            data: structTypeNode([anchorDiscriminatorArg(), amountArg]),
            discriminators: [fieldDiscriminatorNode('discriminator')],
            identifier: 'route',
        });
        expect(getInstructionDiscriminator(node)).toEqual({
            bytes: ANCHOR_BYTES,
            fieldName: 'discriminator',
            kind: 'field',
            offset: 0,
            varName: 'RouteDiscriminator',
        });
    });

    it('handles numeric discriminators', () => {
        const node = instructionNode({
            data: structTypeNode([
                structFieldTypeNode({
                    defaultValue: integerValueNode('2'),
                    defaultValueStrategy: 'omitted',
                    identifier: 'discriminator',
                    type: integerTypeNode('u32'),
                }),
            ]),
            discriminators: [fieldDiscriminatorNode('discriminator')],
            identifier: 'transferSol',
        });
        expect(getInstructionDiscriminator(node)?.bytes).toEqual([2, 0, 0, 0]);
    });

    it('keeps the byte offset of field discriminators that are not first', () => {
        const node = instructionNode({
            data: structTypeNode([
                structFieldTypeNode({ identifier: 'version', type: integerTypeNode('u8') }),
                structFieldTypeNode({
                    defaultValue: integerValueNode('9'),
                    defaultValueStrategy: 'omitted',
                    identifier: 'discriminator',
                    type: integerTypeNode('u8'),
                }),
            ]),
            discriminators: [fieldDiscriminatorNode('discriminator', { offset: 1 })],
            identifier: 'versioned',
        });
        expect(getInstructionDiscriminator(node)).toMatchObject({ bytes: [9], kind: 'field', offset: 1 });
    });

    it('returns constant discriminators at offset 0', () => {
        const node = instructionNode({
            data: structTypeNode([amountArg]),
            discriminators: [
                constantDiscriminatorNode(constantValueNode(integerTypeNode('u8'), integerValueNode('8'))),
            ],
            identifier: 'tagged',
        });
        expect(getInstructionDiscriminator(node)).toEqual({
            bytes: [8],
            fieldName: null,
            kind: 'constant',
            offset: 0,
            varName: 'TaggedDiscriminator',
        });
    });

    it('ignores discriminators without a constant omitted value', () => {
        const cases = [
            instructionNode({ data: structTypeNode([amountArg]), identifier: 'none' }),
            instructionNode({
                data: structTypeNode([
                    structFieldTypeNode({
                        identifier: 'discriminator',
                        type: bytesTypeNode({ transforms: [fixedSizeTransformNode(8)] }),
                    }),
                ]),
                discriminators: [fieldDiscriminatorNode('discriminator')],
                identifier: 'noDefault',
            }),
            instructionNode({
                data: structTypeNode([
                    structFieldTypeNode({
                        defaultValue: bytesValueNode('base16', 'e517cb977ae3ad2a'),
                        defaultValueStrategy: 'optional',
                        identifier: 'discriminator',
                        type: bytesTypeNode({ transforms: [fixedSizeTransformNode(8)] }),
                    }),
                ]),
                discriminators: [fieldDiscriminatorNode('discriminator')],
                identifier: 'optionalStrategy',
            }),
            instructionNode({
                data: structTypeNode([amountArg]),
                discriminators: [
                    constantDiscriminatorNode(constantValueNode(integerTypeNode('u8'), integerValueNode('1')), {
                        offset: 2,
                    }),
                ],
                identifier: 'constantAtOffset',
            }),
        ];
        cases.forEach(node => expect(getInstructionDiscriminator(node), node.identifier).toBeNull());
    });
});

describe('getAccountDiscriminator', () => {
    it('returns the account field discriminator', () => {
        const node = accountNode({
            data: structTypeNode([
                structFieldTypeNode({
                    defaultValue: bytesValueNode('base16', 'e517cb977ae3ad2a'),
                    defaultValueStrategy: 'omitted',
                    identifier: 'discriminator',
                    type: bytesTypeNode({ transforms: [fixedSizeTransformNode(8)] }),
                }),
                structFieldTypeNode({ identifier: 'amount', type: integerTypeNode('u64') }),
            ]),
            discriminators: [fieldDiscriminatorNode('discriminator')],
            identifier: 'bondingCurve',
        });
        expect(getAccountDiscriminator(node)).toEqual({
            bytes: ANCHOR_BYTES,
            fieldName: 'discriminator',
            kind: 'field',
            offset: 0,
            varName: 'BondingCurveDiscriminator',
        });
    });

    it('returns null for accounts without discriminators', () => {
        const node = accountNode({
            data: structTypeNode([structFieldTypeNode({ identifier: 'amount', type: integerTypeNode('u64') })]),
            identifier: 'nonce',
        });
        expect(getAccountDiscriminator(node)).toBeNull();
    });
});
