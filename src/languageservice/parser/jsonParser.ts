import type { ASTNode, ObjectASTNode, PropertyASTNode, StringASTNode } from '../jsonLanguageTypes.js';

import * as Json from 'jsonc-parser';

import {
  ArrayASTNodeImpl,
  BooleanASTNodeImpl,
  NullASTNodeImpl,
  NumberASTNodeImpl,
  ObjectASTNodeImpl,
  PropertyASTNodeImpl,
  StringASTNodeImpl,
} from './jsonDocument.js';

/**
 * Parses JSON text into the AST the schema validators check.
 * @returns the root node, or undefined when the text is empty
 */
export function parseJSONAST(text: string): ASTNode | undefined {
  const root = Json.parseTree(text);
  return root ? toASTNode(undefined, root) : undefined;
}

function toASTNode(parent: ASTNode | undefined, node: Json.Node): ASTNode {
  switch (node.type) {
    case 'object': {
      const result = new ObjectASTNodeImpl(parent, undefined, node.offset, node.length);
      for (const child of node.children ?? []) {
        result.properties.push(toPropertyNode(result, child));
      }
      return result;
    }
    case 'array': {
      const result = new ArrayASTNodeImpl(parent, undefined, node.offset, node.length);
      for (const child of node.children ?? []) {
        result.items.push(toASTNode(result, child));
      }
      return result;
    }
    case 'string': {
      const result = new StringASTNodeImpl(parent, undefined, node.offset, node.length);
      result.value = node.value;
      return result;
    }
    case 'number': {
      const result = new NumberASTNodeImpl(parent, undefined, node.offset, node.length);
      result.value = node.value;
      result.isInteger = Number.isInteger(node.value);
      return result;
    }
    case 'boolean':
      return new BooleanASTNodeImpl(parent, undefined, node.value, String(node.value), node.offset, node.length);
    default:
      return new NullASTNodeImpl(parent, undefined, node.offset, node.length);
  }
}

function toPropertyNode(parent: ObjectASTNode, node: Json.Node): PropertyASTNode {
  const result = new PropertyASTNodeImpl(parent, undefined, node.offset, node.length);
  const [keyNode, valueNode] = node.children;
  result.keyNode = toASTNode(result, keyNode) as StringASTNode;
  if (valueNode) {
    result.valueNode = toASTNode(result, valueNode);
  }
  result.colonOffset = node.colonOffset ?? -1;
  return result;
}
