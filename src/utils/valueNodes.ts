import { InjectedValueNode, IntegerTypeNode, isNode, Node, TypeNode, VALUE_NODE_KINDS, ValueNode } from '@codama/nodes';

/**
 * Whether a default value is a literal the renderer can write, rather than an `injectedValueNode`
 * resolved from the instruction context, e.g. a PDA bump, which the renderer does not resolve.
 */
export function isLiteralValueNode(node: Node): node is Exclude<ValueNode, InjectedValueNode> {
    return isNode(node, VALUE_NODE_KINDS) && !isNode(node, 'injectedValueNode');
}

/**
 * The size of a type node from its own transforms, i.e. a fixed number of bytes or a size prefix.
 * Transforms apply innermost first, so the first size transform is the one closest to the data.
 */
export function getSize(node: TypeNode): IntegerTypeNode | number | null {
    for (const transform of node.transforms ?? []) {
        if (isNode(transform, 'fixedSizeTransformNode')) return transform.size;
        if (isNode(transform, 'sizePrefixTransformNode')) return transform.prefix;
    }
    return null;
}
