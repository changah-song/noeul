-- Very easy English books (18 picture books and early readers).
-- 1. DONE 2026-12-07: the 18 EPUBs were uploaded to Storage > public-library > en
--    and these rows inserted, hidden as target_language = 'en-pending' (the app only
--    asks for 'en'). Re-running the insert is harmless (on conflict do nothing).
-- 2. After the app release that bundles their covers, blurbs and levels
--    (libraryMeta.js, library-i18n/, library-*.generated.json), publish them:
--      update public.public_library set target_language = 'en' where target_language = 'en-pending';
insert into public.public_library (id, title, author, storage_path, file_size_bytes, target_language, is_featured, difficulty_label)
values
  ('6a1f0c2e-3b51-4c8e-9e1a-1e2b7d0a0001', 'A Very Tall Man', 'Cornelius Wambi Gulere', 'en/A Very Tall Man.epub', 996853, 'en-pending', false, 'comfortable'),
  ('6a1f0c2e-3b51-4c8e-9e1a-1e2b7d0a0002', 'Johnny Crow''s Garden', 'L. Leslie Brooke', 'en/Johnny Crows Garden.epub', 1494962, 'en-pending', false, 'comfortable'),
  ('6a1f0c2e-3b51-4c8e-9e1a-1e2b7d0a0003', 'Millions of Cats', 'Wanda Gág', 'en/Millions of Cats.epub', 3739375, 'en-pending', false, 'comfortable'),
  ('6a1f0c2e-3b51-4c8e-9e1a-1e2b7d0a0004', 'The Little Red Hen', 'Florence White Williams', 'en/The Little Red Hen.epub', 1839878, 'en-pending', false, 'comfortable'),
  ('6a1f0c2e-3b51-4c8e-9e1a-1e2b7d0a0005', 'The Story of a Fierce Bad Rabbit', 'Beatrix Potter', 'en/The Story of a Fierce Bad Rabbit.epub', 772185, 'en-pending', false, 'comfortable'),
  ('6a1f0c2e-3b51-4c8e-9e1a-1e2b7d0a0006', 'Tom the Banana Seller', 'Humphreys Odunga', 'en/Tom the Banana Seller.epub', 1015750, 'en-pending', false, 'comfortable'),
  ('6a1f0c2e-3b51-4c8e-9e1a-1e2b7d0a0007', 'My Red Ball', 'Marion Drew', 'en/My Red Ball.epub', 2452523, 'en-pending', false, 'comfortable'),
  ('6a1f0c2e-3b51-4c8e-9e1a-1e2b7d0a0008', 'How Far?', 'Mercy Chrimon and Lawrence Simon', 'en/How Far.epub', 894657, 'en-pending', false, 'comfortable'),
  ('6a1f0c2e-3b51-4c8e-9e1a-1e2b7d0a0009', 'Porridge', 'Zimbili Dlamini and Hlengiwe Zondi', 'en/Porridge.epub', 1542770, 'en-pending', false, 'comfortable'),
  ('6a1f0c2e-3b51-4c8e-9e1a-1e2b7d0a0010', 'Where Is Lulu?', 'Mohale Mashigo', 'en/Where Is Lulu.epub', 1165984, 'en-pending', false, 'comfortable'),
  ('6a1f0c2e-3b51-4c8e-9e1a-1e2b7d0a0011', 'A House for Mouse', 'Michele Fry', 'en/A House for Mouse.epub', 1602413, 'en-pending', false, 'comfortable'),
  ('6a1f0c2e-3b51-4c8e-9e1a-1e2b7d0a0012', 'Who Is Big?', 'Sara Saunders', 'en/Who Is Big.epub', 485017, 'en-pending', false, 'comfortable'),
  ('6a1f0c2e-3b51-4c8e-9e1a-1e2b7d0a0013', 'The Pot That Died', 'Peter Kisakye', 'en/The Pot That Died.epub', 1609332, 'en-pending', false, 'comfortable'),
  ('6a1f0c2e-3b51-4c8e-9e1a-1e2b7d0a0014', 'Run Rabbit Run!', 'Phumy Zikode', 'en/Run Rabbit Run.epub', 2092133, 'en-pending', false, 'comfortable'),
  ('6a1f0c2e-3b51-4c8e-9e1a-1e2b7d0a0015', 'Who Is the Next Ruler?', 'Athieno Gertrude and Owino Ogot', 'en/Who Is the Next Ruler.epub', 1655031, 'en-pending', false, 'comfortable'),
  ('6a1f0c2e-3b51-4c8e-9e1a-1e2b7d0a0016', 'Rafiki''s Style', 'Louis Greenberg', 'en/Rafikis Style.epub', 1133408, 'en-pending', false, 'comfortable'),
  ('6a1f0c2e-3b51-4c8e-9e1a-1e2b7d0a0017', 'The Story of the Three Little Pigs', 'L. Leslie Brooke', 'en/The Story of the Three Little Pigs.epub', 598358, 'en-pending', false, 'comfortable'),
  ('6a1f0c2e-3b51-4c8e-9e1a-1e2b7d0a0018', 'The House That Jack Built', 'Randolph Caldecott', 'en/The House That Jack Built.epub', 1051570, 'en-pending', false, 'comfortable')
on conflict (id) do nothing;
