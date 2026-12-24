import { LIBRARY_META } from '../assets/data/public-domain/libraryMeta';

const CREATIVE_COMMONS = /\bCC BY(?:-[A-Z]{2})*(?: \d\.\d)?/;

// The Creative Commons licence of a library book ("CC BY 4.0"), or null when
// the book is in the public domain. Bundled books carry their own; the English
// library's rows don't, so theirs is looked up by library id.
export const getBookLicense = (book) => {
  const category = book?.attributionCategory
    ?? LIBRARY_META[book?.publicLibraryId ?? book?.publicDomainId]?.attributionCategory;
  return String(category ?? '').match(CREATIVE_COMMONS)?.[0] ?? null;
};
