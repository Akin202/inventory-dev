# Rotating the master encryption key

Rotate `ENCRYPTION_MASTER_KEY` once a year, or straight away if it may have leaked
(for example, someone who had Vercel env access leaves).

Each workspace's secrets are encrypted with that workspace's own data key (DEK).
The master key only encrypts ("wraps") those DEKs. Rotating it re-wraps each DEK
under the new key. No secret is decrypted or re-encrypted, and nobody has to
re-enter anything. The app stays up the whole time.

## Steps

1. **Make a new key.** Run `openssl rand -hex 32`. Keep it in the password manager next to the old key.

2. **Deploy with both keys.** In Vercel → Project → Settings → Environment Variables (Production):
   - set `ENCRYPTION_MASTER_KEY_PREVIOUS` to the **old** key
   - set `ENCRYPTION_MASTER_KEY` to the **new** key

   Redeploy. The app now opens DEKs with either key and wraps new workspaces with the new one.

3. **Dry run.** Put the same four values in a local, untracked file:

   ```bash
   # .env.rotation (matched by .gitignore's .env.* rule; delete it afterwards)
   NEXT_PUBLIC_SUPABASE_URL=...
   SUPABASE_SERVICE_ROLE_KEY=...
   ENCRYPTION_MASTER_KEY=<new>
   ENCRYPTION_MASTER_KEY_PREVIOUS=<old>
   ```

   ```bash
   node --env-file=.env.rotation scripts/rotate-master-key.ts
   ```

   It prints how many workspaces will be rotated. If any are **unreadable**, stop: neither key
   opens them. Find the right old key before going further.

4. **Apply.**

   ```bash
   node --env-file=.env.rotation scripts/rotate-master-key.ts --apply
   ```

   Each workspace is updated only if its row still holds the old wrap, and each one writes an
   `org.master_key_rotate` row to the audit log. If it reports a conflict, run it again.
   Running it twice is safe: workspaces already on the new key are skipped.

5. **Remove the old key.** Delete `ENCRYPTION_MASTER_KEY_PREVIOUS` from Vercel and redeploy.
   Open any project and reveal one secret to confirm it still works. Then delete
   `.env.rotation` and destroy the old key.

## If something goes wrong

- **The app can't open secrets after step 5.** Put `ENCRYPTION_MASTER_KEY_PREVIOUS` back,
  redeploy, and run step 4 again.
- **The new key is lost.** Any workspace already re-wrapped under it cannot be recovered,
  and its secrets have to be entered again. That is why step 1 says to save the new key first.
