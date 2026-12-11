"""Add the new-cover sentence to the credits page of the 12 CC BY easy books.

The CC BY 4.0 licence asks us to say what we changed. The library now shows a
cover we made from one of each book's illustrations, so each book's credits
page gets one more sentence saying so.

This downloads the live EPUBs from the public storage bucket, writes the
updated copies to OUT_DIR, and writes OUT_DIR/update-sizes.sql with the new
file sizes. Books that already carry the sentence are skipped, so it is safe
to run again after the upload to check that everything went up.

    python backend/scripts/add_easy_book_cover_credit.py OUT_DIR

The bucket URL comes from EXPO_PUBLIC_SUPABASE_URL, or from frontend/.env.
After it runs: Supabase dashboard > Storage > public-library > en, upload the
EPUBs from OUT_DIR replacing the files of the same names, then run
update-sizes.sql in the SQL Editor.
"""

import io
import os
import sys
import urllib.parse
import urllib.request
import zipfile

BOOKS = [
    'A House for Mouse',
    'A Very Tall Man',
    'How Far',
    'My Red Ball',
    'Porridge',
    'Rafikis Style',
    'Run Rabbit Run',
    'The Pot That Died',
    'Tom the Banana Seller',
    'Where Is Lulu',
    'Who Is Big',
    'Who Is the Next Ruler',
]

CREDITS = 'OEBPS/text/credits.xhtml'
OLD = 'Changes: reformatted for the Noeul app (layout and fonts).'
OLD_TYPO = 'Changes: reformatted for the Noeul app (layout and fonts), and one typing error corrected.'
ADDED = (' The cover shown in the Noeul library is new, made from one of this '
         'book&#8217;s illustrations.')


def supabase_url():
    url = os.environ.get('EXPO_PUBLIC_SUPABASE_URL')
    if url:
        return url.rstrip('/')
    env = os.path.join(os.path.dirname(__file__), '..', '..', 'frontend', '.env')
    with open(env) as f:
        for line in f:
            if line.startswith('EXPO_PUBLIC_SUPABASE_URL='):
                return line.split('=', 1)[1].strip().strip('"').rstrip('/')
    sys.exit('Set EXPO_PUBLIC_SUPABASE_URL or add it to frontend/.env')


def updated(epub_bytes):
    """The EPUB with the sentence added, or None if it is already there."""
    zin = zipfile.ZipFile(io.BytesIO(epub_bytes))
    credits = zin.read(CREDITS).decode()
    if ADDED.strip() in credits:
        return None
    old = next((o for o in (OLD, OLD_TYPO) if o in credits), None)
    if old is None:
        raise ValueError('credits page has no "Changes:" line')
    credits = credits.replace(old, old + ADDED, 1)
    out = io.BytesIO()
    with zipfile.ZipFile(out, 'w') as zout:
        for info in zin.infolist():
            data = credits.encode() if info.filename == CREDITS else zin.read(info.filename)
            # The mimetype entry has to stay first and uncompressed.
            kind = zipfile.ZIP_STORED if info.filename == 'mimetype' else zipfile.ZIP_DEFLATED
            zout.writestr(info, data, compress_type=kind)
    return out.getvalue()


def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    out_dir = sys.argv[1]
    os.makedirs(out_dir, exist_ok=True)
    base = supabase_url() + '/storage/v1/object/public/public-library/'
    sql = []
    for name in BOOKS:
        path = f'en/{name}.epub'
        with urllib.request.urlopen(base + urllib.parse.quote(path)) as r:
            live = r.read()
        new = updated(live)
        if new is None:
            print(f'already done  {name}')
            continue
        with open(os.path.join(out_dir, f'{name}.epub'), 'wb') as f:
            f.write(new)
        sql.append(f"update public.public_library set file_size_bytes = {len(new)} "
                   f"where storage_path = '{path}';")
        print(f'updated       {name} ({len(live)} -> {len(new)} bytes)')
    if sql:
        with open(os.path.join(out_dir, 'update-sizes.sql'), 'w') as f:
            f.write('\n'.join(sql) + '\n')
        print(f'\n{len(sql)} EPUBs and update-sizes.sql are in {out_dir}')
    else:
        print('\nAll 12 books already have the sentence.')


if __name__ == '__main__':
    main()
