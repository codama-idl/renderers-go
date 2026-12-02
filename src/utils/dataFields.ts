import { CODAMA_ERROR__RENDERERS__UNSUPPORTED_NODE, CodamaError } from '@codama/errors';
import { AccountNode, InstructionNode, isNode, StructFieldTypeNode } from '@codama/nodes';

/**
 * The fields of the instruction data, which is either absent or a struct.
 * Instruction data linking to a defined type is not supported.
 */
export function getInstructionDataFields(instruction: InstructionNode): StructFieldTypeNode[] {
    if (!instruction.data) return [];
    if (isNode(instruction.data, 'structTypeNode')) return instruction.data.fields ?? [];
    throw new CodamaError(CODAMA_ERROR__RENDERERS__UNSUPPORTED_NODE, { path: [instruction, instruction.data] });
}

/**
 * The fields of the account data, which must be a struct.
 * Account data of any other type, e.g. a link to a defined type, is not supported.
 */
export function getStructDataFields(account: AccountNode): StructFieldTypeNode[] {
    if (isNode(account.data, 'structTypeNode')) return account.data.fields ?? [];
    throw new CodamaError(CODAMA_ERROR__RENDERERS__UNSUPPORTED_NODE, { path: [account, account.data] });
}
