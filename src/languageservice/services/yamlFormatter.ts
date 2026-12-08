/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Red Hat, Inc. All rights reserved.
 *  Copyright (c) Adam Voss. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { FormattingOptions } from 'vscode-languageserver-types';
import { Range, Position, TextEdit } from 'vscode-languageserver-types';
import type { CustomFormatterOptions, LanguageSettings, QuoteStyle } from '../yamlLanguageService.js';
import type { Options, Plugin } from 'prettier';
import { utils as docUtils } from 'prettier/doc';
import * as yamlPlugin from 'prettier/plugins/yaml';
import * as estreePlugin from 'prettier/plugins/estree';
import { format } from 'prettier/standalone';
import type { TextDocument } from 'vscode-languageserver-textdocument';

/**
 * Returns the configured quote style, or `undefined` when `quoteStyle` is unset or invalid.
 * In that case Prettier's own quote handling is used with the deprecated `singleQuote` setting.
 */
export function getQuoteStyle(options: CustomFormatterOptions | undefined): QuoteStyle | undefined {
  const quoteStyle = options?.quoteStyle;
  return quoteStyle === 'double' || quoteStyle === 'single' || quoteStyle === 'preserve' ? quoteStyle : undefined;
}

const yamlPrinter = yamlPlugin.printers.yaml;

/**
 * Prettier picks whichever quote needs fewer escapes, ignoring `singleQuote` for strings containing quotes.
 * This printer forces each quoted string to use the original quote (`preserve`) or the preferred one.
 */
function createQuotePlugin(preserveQuotes: boolean): Plugin {
  return {
    ...yamlPlugin,
    printers: {
      yaml: {
        ...yamlPrinter,
        print(path, options, print, args) {
          const printed = yamlPrinter.print(path, options, print, args);
          const { node } = path;
          if ((node.type !== 'quoteSingle' && node.type !== 'quoteDouble') || !Array.isArray(printed)) {
            return printed;
          }

          const quote = (preserveQuotes ? node.type === 'quoteSingle' : options.singleQuote) ? "'" : '"';
          // Escape sequences in double quotes have no single-quoted equivalent.
          const raw = options.originalText.slice(node.position.start.offset, node.position.end.offset);
          if (quote === "'" && node.type === 'quoteDouble' && raw.includes('\\')) {
            return printed;
          }

          // Prettier wraps the scalar as group([quote, value, quote]) next to its comments, tag, and anchor.
          return printed.map((part) => {
            if (typeof part !== 'object' || Array.isArray(part) || part.type !== 'group') {
              return part;
            }
            const { contents } = part;
            if (!Array.isArray(contents) || contents.length !== 3 || contents[0] === quote) {
              return part;
            }

            // Convert Prettier's escaping to the target quote while keeping its line wrapping.
            const value = docUtils.mapDoc(contents[1], (chunk) => {
              if (typeof chunk !== 'string') {
                return chunk;
              }
              return quote === "'"
                ? chunk.replace(/'/g, "''")
                : chunk.replace(/\\/g, '\\\\').replace(/''/g, "'").replace(/"/g, '\\"');
            });
            return { ...part, contents: [quote, value, quote] };
          });
        },
      },
    },
  };
}

const quotePlugin = createQuotePlugin(false);
const preserveQuotesPlugin = createQuotePlugin(true);

export class YAMLFormatter {
  private formatterEnabled = true;

  public configure(shouldFormat: LanguageSettings): void {
    if (shouldFormat) {
      this.formatterEnabled = shouldFormat.format;
    }
  }

  public async format(
    document: TextDocument,
    options: Partial<FormattingOptions> & CustomFormatterOptions = {}
  ): Promise<TextEdit[]> {
    if (!this.formatterEnabled) {
      return [];
    }

    try {
      const text = document.getText();

      const quoteStyle = getQuoteStyle(options);
      const prettierOptions: Options = {
        parser: 'yaml',
        plugins: [
          quoteStyle === undefined ? yamlPlugin : quoteStyle === 'preserve' ? preserveQuotesPlugin : quotePlugin,
          estreePlugin,
        ],

        // --- FormattingOptions ---
        tabWidth: (options.tabWidth as number) || options.tabSize,

        // --- CustomFormatterOptions ---
        singleQuote: quoteStyle === undefined ? options.singleQuote : quoteStyle === 'single',
        bracketSpacing: options.bracketSpacing,
        // 'preserve' is the default for Options.proseWrap. See also server.ts
        proseWrap: 'always' === options.proseWrap ? 'always' : 'never' === options.proseWrap ? 'never' : 'preserve',
        printWidth: options.printWidth,
        trailingComma: options.trailingComma === false ? 'none' : 'all',
      };

      const formatted = await format(text, prettierOptions);
      if (formatted === text) {
        return [];
      }

      return [TextEdit.replace(Range.create(Position.create(0, 0), document.positionAt(text.length)), formatted)];
    } catch {
      return [];
    }
  }
}
