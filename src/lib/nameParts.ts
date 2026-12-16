export interface NameParts {
  firstName: string;
  middleName: string;
  lastName: string;
  suffixName: string;
}

export function emptyNameParts(): NameParts {
  return { firstName: '', middleName: '', lastName: '', suffixName: '' };
}

const SUFFIXES = ['jr', 'sr', 'ii', 'iii', 'iv', 'v'];

export function isSuffix(token: string): boolean {
  return SUFFIXES.includes(token.replace(/\.$/, '').toLowerCase());
}

/** Splits a stored full name into its components (suffix aware). */
export function splitFullName(fullName: string | null | undefined): NameParts {
  const toks = (fullName ?? '').split(/\s+/).filter(Boolean);
  let suffixName = '';
  if (toks.length >= 2 && isSuffix(toks[toks.length - 1])) {
    suffixName = toks.pop() as string;
  }
  const firstName = toks.shift() ?? '';
  const lastName = toks.pop() ?? '';
  return { firstName, middleName: toks.join(' '), lastName, suffixName };
}

/** Composes the display name from the components (server composes identically). */
export function composeFullName(p: NameParts): string {
  return [p.firstName, p.middleName, p.lastName, p.suffixName]
    .map((s) => s.trim())
    .filter(Boolean)
    .join(' ');
}
