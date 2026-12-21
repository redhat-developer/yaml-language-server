/*---------------------------------------------------------------------------------------------
 *  Copyright (c) IBM Corp. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import l10n from '@vscode/l10n';
import { URI } from 'vscode-uri';
import { isValidIPV6 } from './baseValidator.js';

// Note that IPV6 addresses are surrounded in `[]`
const PERMISSIVE_IPV6 = /\[[A-Fa-f0-9:.]+\]/;
// Covers the domain name and IPV4 usecases (IPV4-like strings with out of range numbers are allowed as domains)
const PERMISSIVE_DOMAIN = /[^/[\]:]+/;
const PERMISSIVE_AUTHORITY = new RegExp(`//([^@/]+@)?(${PERMISSIVE_DOMAIN.source}|${PERMISSIVE_IPV6.source})(:[^/]*)?(?:/|$)`);

/**
 * Validates the given URI, returning a validation message if the URI is invalid.
 *
 * @param uri the uri to validate
 * @param asUriReference true if it should be treated as a URI reference, false if it should be treated as a full URI
 * @returns the validation message, or undefined if the URI is valid
 */
export function validateURI(uri: string, asUriReference: boolean): string | undefined {
  if (!uri) {
    if (asUriReference) {
      return undefined;
    }
    return l10n.t('URI expected.');
  }

  const match = /[^-:/?#[\]@!$&'()*+,;=A-Za-z0-9._~%]/.exec(uri);
  if (match) {
    return l10n.t("Invalid characters in URI: '{0}'", match[0]);
  }

  const pctMatch = /%$|%[0-9A-Fa-f]$|%.?[^0-9A-Fa-f]/.exec(uri);
  if (pctMatch) {
    return l10n.t("Invalid percent encoding in URI: '{0}'", pctMatch[0]);
  }

  // validate userinfo and port
  const extractedAuthority = PERMISSIVE_AUTHORITY.exec(uri);
  if (extractedAuthority) {
    if (extractedAuthority[1]) {
      const userinfo = extractedAuthority[1].substring(0, extractedAuthority[1].length - 1);
      const userinfoMatch = /[^-:!$&'()*+,;=A-Za-z0-9._~%]/.exec(userinfo);
      if (userinfoMatch) {
        return l10n.t("Invalid character in URI userinfo: '{0}'", userinfoMatch[0]);
      }
    }

    if (extractedAuthority[2]) {
      if (PERMISSIVE_IPV6.test(extractedAuthority[2])) {
        // remove the `[]`
        const cleanedIPV6 = extractedAuthority[2].substring(1, extractedAuthority[2].length - 1);
        if (!isValidIPV6(cleanedIPV6)) {
          return l10n.t("Invalid IPV6 address in URI authority '{0}'", extractedAuthority[2]);
        }
      } else {
        const authMatcher = /[:/?#[\]@]/.exec(extractedAuthority[2]);
        if (authMatcher) {
          return l10n.t("Invalid character in URI authority '{0}'", authMatcher[0]);
        }
      }
    }

    if (extractedAuthority[3]) {
      const port = extractedAuthority[3].substring(1);
      if (isNaN(Number(port)) || Number(port) < 0) {
        if (/[A-Fa-f0-9:.]+/.test(port)) {
          return l10n.t('IPv6 addresses in URIs must be surrounded in square braces');
        }
        return l10n.t("Invalid port in URI: '{0}'", port);
      }
    }
  }

  try {
    const parsedUri = URI.parse(uri);
    if (!asUriReference && (!parsedUri.scheme || !uri.startsWith(parsedUri.scheme))) {
      return l10n.t('URI with a scheme is expected.');
    }

    const schemeMatch = /^[^A-Za-z]|[^A-Za-z0-9+-.]/.exec(parsedUri.scheme);
    if (schemeMatch) {
      return l10n.t("Invalid character in URI scheme: '{0}'", schemeMatch[0]);
    }

    const pathMatch = /[[\]]/.exec(parsedUri.path);
    if (pathMatch) {
      return l10n.t("Invalid character in URI path: '{0}'", pathMatch[0]);
    }
  } catch (e: unknown) {
    return e instanceof Error ? e.message : String(e);
  }

  return undefined;
}
