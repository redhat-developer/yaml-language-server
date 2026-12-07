/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Red Hat, Inc. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { FoldingRange, FoldingRangeKind, Range } from 'vscode-languageserver-types';
import { CST, Lexer } from 'yaml';
import type { FoldingRangesContext } from '../yamlTypes.js';
import type { ASTNode } from '../jsonLanguageTypes.js';
import { yamlDocumentsCache } from '../parser/yaml-documents.js';
import type { TextDocument } from 'vscode-languageserver-textdocument';

export function getFoldingRanges(document: TextDocument, context: FoldingRangesContext): FoldingRange[] | undefined {
  if (!document) {
    return;
  }
  const regions = getRegionFoldingRanges(document);
  const structuralRanges: FoldingRange[] = [];
  const doc = yamlDocumentsCache.getYamlDocument(document);
  for (const ymlDoc of doc.documents) {
    if (doc.documents.length > 1) {
      structuralRanges.push(createNormalizedFolding(document, ymlDoc.root));
    }
    ymlDoc.visit((node) => {
      if (node.type === 'object' && node.parent?.type === 'array') {
        structuralRanges.push(createNormalizedFolding(document, node));
      }
      if (node.type === 'property' && node.valueNode) {
        switch (node.valueNode.type) {
          case 'array':
          case 'object':
            structuralRanges.push(createNormalizedFolding(document, node));
            break;
          case 'string': {
            // check if it is a multi-line string
            const nodePosn = document.positionAt(node.offset);
            const valuePosn = document.positionAt(node.valueNode.offset + node.valueNode.length);
            if (nodePosn.line !== valuePosn.line) {
              structuralRanges.push(createNormalizedFolding(document, node));
            }
            break;
          }
          default:
            return true;
        }
      }
      return true;
    });
  }
  // Drop structural folds that cross a #region fold or share its start line
  const result = regions.length
    ? regions.concat(structuralRanges.filter((range) => !regions.some((region) => conflictsWithRegion(range, region))))
    : structuralRanges;
  const rangeLimit = context && context.rangeLimit;
  if (typeof rangeLimit !== 'number' || result.length <= rangeLimit) {
    return result;
  }
  if (context && context.onRangeLimitExceeded) {
    context.onRangeLimitExceeded(document.uri);
  }

  return result.slice(0, context.rangeLimit);
}

function getRegionFoldingRanges(document: TextDocument): FoldingRange[] {
  const text = document.getText();
  const marker = /#[ \t]*(end)?region\b/;
  if (!marker.test(text)) {
    return [];
  }

  const starts: number[] = [];
  const regions: FoldingRange[] = [];
  let offset = 0;
  let scalar = false;
  for (const token of new Lexer().lex(text)) {
    if (scalar) {
      scalar = false;
    } else if (token === CST.SCALAR) {
      scalar = true;
      continue;
    } else if (token === CST.DOCUMENT || token === CST.FLOW_END) {
      continue;
    } else if (token.startsWith('#')) {
      const match = marker.exec(token);
      if (match?.index === 0) {
        const { line, character } = document.positionAt(offset);
        if (!text.slice(offset - character, offset).trim()) {
          if (match[1]) {
            const start = starts.pop();
            if (start !== undefined) {
              regions.push(FoldingRange.create(start, line, undefined, undefined, FoldingRangeKind.Region));
            }
          } else {
            starts.push(line);
          }
        }
      }
    }
    offset += token.length;
  }
  return regions.sort((a, b) => a.startLine - b.startLine);
}

function conflictsWithRegion({ startLine, endLine }: FoldingRange, region: FoldingRange): boolean {
  return (
    startLine === region.startLine ||
    (startLine < region.startLine && region.startLine <= endLine && endLine < region.endLine) ||
    (region.startLine < startLine && startLine <= region.endLine && region.endLine < endLine)
  );
}

function createNormalizedFolding(document: TextDocument, node: ASTNode): FoldingRange {
  const startPos = document.positionAt(node.offset);
  let endPos = document.positionAt(node.offset + node.length);
  const textFragment = document.getText(Range.create(startPos, endPos));
  const newLength = textFragment.length - textFragment.trimRight().length;
  if (newLength > 0) {
    endPos = document.positionAt(node.offset + node.length - newLength);
  }
  return FoldingRange.create(startPos.line, endPos.line, startPos.character, endPos.character);
}
