# Runbook: client onboarding setup (stage 2)

How to set up a client's GitHub and Contentful from the onboarding app, and what to do by hand. Written for Tyrone, so you can follow it without the chat. The design is in the `ONBOARD-08`–`14` specs and `RECON-STAGE2.md`; the build record is in `PROGRESS-ONBOARD.md`.

**What the app can and can't do:**
- **Automatically:**
  - create the client's private website repository;
  - invite ByteFlow's developers;
  - commit the briefing files (`CLAUDE.md`, `docs/PROJECT.md`);
  - create the starter Contentful content model.
- **Everything else is a checklist item with instructions.** Every automatic step can also be done by hand (**Mark done by hand** in the Setup panel).
- **It never deletes anything** in a client's account. There is no delete in its code.
- **It never stores a client's password or token.** Only two app keys, ByteFlow's own, live in the server's env.

---

## A. One-time setup (tick each box)

### A1. Practice ("sandbox") accounts, so the first real runs never touch a client

- [ ] Create a free GitHub organization you own, e.g. `byteflow-sandbox`: profile picture → Settings → Organizations → New organization.
- [ ] Create a free Contentful space you own, in a Contentful organization you control. Note its **space ID** (Settings → General settings).

### A2. Register the GitHub App (under the account you choose)

1. Personal account: profile picture → Settings → Developer settings → GitHub Apps → **New GitHub App**. An organization you own: its Settings → Developer settings → GitHub Apps.
2. Fill it in from `src/lib/onboarding/provision/github/app-manifest.json`:
   - **Name:** ByteFlow Setup. If it's taken, use a variant.
   - **Webhook:** untick Active.
   - **Callback, setup URL and user authorization:** none.
   - **Repository permissions:** Repository creation **write**, Administration **write**, Contents **write**, Metadata **read**.
   - **Organization or account permissions:** none.
   - **"Where can this GitHub App be installed?":** **Any account**.
3. Note the **App ID** and the **slug** (the last part of the app's public URL).
4. **Generate a private key**, which downloads a `.pem` file. Save it in your password manager.
5. Install the app on your sandbox organization: "Only select repositories". Pick any one repository; create an empty one first if there are none.

### A3. Register the Contentful app (in the Contentful organization you choose)

1. Organization settings → Apps → **Create app**, named "ByteFlow Setup". No app locations are needed: it's backend only.
2. In the app's settings, open **Security** (key pairs) → **Generate key pair**. Contentful keeps the public key; save the downloaded private key in your password manager.
3. Allow other organizations to install it (Contentful's "AccessGrant" / sharing for apps). The install link is `https://app.contentful.com/deeplink?link=apps&id=<APP_DEFINITION_ID>`, and the Setup panel shows it.
4. Note the **App definition ID**.
5. Install the app in your sandbox space, in the master environment.

> Unverified until the sandbox run: whether a client on Contentful **Free or Lite** can install another organization's app. If it can't, the content model stays a by-hand checklist item: S2.8, with the downloads in the Setup panel.

### A4. Settings on the droplet

The live site runs from the droplet's Docker Compose stack, using `main`'s compose file and the `.env` next to it. Add these to that `.env`:

| Variable | Value |
| --- | --- |
| `ONBOARDING_PROVISIONING_ENABLED` | `true` to allow automatic setup; leave it empty to switch it off (the kill switch) |
| `ONBOARDING_PROVISIONERS` | your sign-in email (comma-separated if more than one) |
| `ONBOARDING_ALLOW_CLIENT_ACCOUNTS` | `true` **only on the live droplet**, and only once the sandbox run has passed |
| `ONBOARDING_SANDBOX_ACCOUNTS` | `byteflow-sandbox,<sandbox space id>` |
| `ONBOARDING_GITHUB_APP_ID` | the App ID |
| `ONBOARDING_GITHUB_APP_SLUG` | the slug |
| `ONBOARDING_GITHUB_APP_PRIVATE_KEY` | the `.pem` as **one line of base64**; see below |
| `ONBOARDING_GITHUB_COLLABORATORS` | `Tjohnson245,tyrone-johnson245` |
| `ONBOARDING_CONTENTFUL_APP_DEFINITION_ID` | the App definition ID |
| `ONBOARDING_CONTENTFUL_APP_PRIVATE_KEY` | the Contentful private key as one line of base64 |

Make a key one line of base64:
- Linux: `base64 -w0 key.pem`
- macOS: `base64 -i key.pem | tr -d '\n'`
- PowerShell: `[Convert]::ToBase64String([IO.File]::ReadAllBytes((Resolve-Path key.pem)))`

Then **`docker compose up -d`**. A `restart` doesn't re-read `.env`.

**Check it.** Open any approved onboarding → Plan tab → Setup → **Server setup check**. Every line should show ✓. It shows only present/missing, never a value.

### A5. Before the first real use

1. **Apply the stage 2 database migration to the live Supabase project.** This creates the connection, run and lock tables. With the Supabase CLI linked to the live project:
   ```
   npx supabase@3.4.0 db push --dry-run   # should list 20261128200000_onboarding_stage2.sql only
   npx supabase@3.4.0 db push
   ```
2. **Deploy the stage 2 code to the droplet.** The droplet runs `main`; this work is on `feat/onboarding-app`. Merge it into `main` keeping `main`'s Docker and Caddy files, then deploy as usual.
3. **Do the sandbox run (section E)** before setting `ONBOARDING_ALLOW_CLIENT_ACCOUNTS=true`.

---

## B. Per client

1. **Create the onboarding** and select its tools. **Build the setup plan**, review it, confirm each flagged step, and **Approve**. Approving changes nothing anywhere.
2. **Send the client the checklist items** in the Workflow's "Tool setup checklist". Each has **How to do this** with the exact steps. The client's part:
   - **GitHub:**
     - create or confirm their organization;
     - allow members to create private repositories;
     - install ByteFlow Setup from the install link (one repository picked, or "All repositories" if they have none);
     - send you the organization name.
   - **Contentful:**
     - create the account and organization, and choose a plan (Lite is the usual commercial choice; Free isn't for commercial use);
     - create the website space;
     - install ByteFlow Setup from the install link;
     - send you the space ID.
   - **Later:** API keys into the site's hosting, invite their team, and the Figma, Paper and Framer items.
3. **Connect.** Plan tab → Setup:
   - **GitHub card:** type the organization → **Check connection** → read the organization shown → **Yes — connect**.
   - **Contentful card:** space ID (environment `master`) → Check → check the space name or ID is the client's → **Yes — connect**.
4. **Start setup.** Check the repository name (suggested `<client>-website`) and **tick which developer accounts to invite** (none is pre-ticked). Read the exact summary, then **Confirm and start**. Steps run in order. If one stops, the panel says why. Use **Retry** or **Continue setup** once the cause is fixed.
5. **Developers accept** their GitHub invitations within 7 days (checklist item).

---

## C. When a step doesn't finish

| What you see | Meaning | What to do |
| --- | --- | --- |
| "Waiting: the client installs the ByteFlow Setup app…" | No connection yet | Send the install link; connect (B3) |
| "…removed the ByteFlow Setup app — reconnect" (connection *revoked*) | The client uninstalled or suspended the app | Ask them to reinstall, then connect again |
| **Failed — can retry** (with a time) | Network, rate limit or vendor outage | Press **Retry** after the time shown |
| **Failed** | A permanent refusal, e.g. a branch protection rule or a missing permission | Read the message; fix it on the client's side and Retry, or **Do it by hand** |
| **Blocked — needs a person** | Something already exists that this setup didn't create: a repository name, a briefing file, or a content type that differs | Check it. If it's right, **Mark done by hand**; otherwise approve again with another name |
| "Automatic setup is off on this server" | Kill switch off, you're not on the list, or not configured | **Server setup check**, or just do the steps by hand |
| "This server may only touch the practice (sandbox) accounts…" | `ONBOARDING_ALLOW_CLIENT_ACCOUNTS` isn't `true` here | Expected anywhere except the live droplet |
| The plan changed after approval: run *stopped* | Tools were changed | Review and approve again. Steps already done are **adopted**, not redone |

**By hand, always available:**
- **Do it by hand** opens the step's instructions.
- **Mark done by hand** records it, with your name and the time.
- The briefing files and the content model have **Download** buttons.

---

## D. Undoing a setup (by hand only; the app never deletes)

| Step | What it created | Where to remove it |
| --- | --- | --- |
| Create repository | One private repository in the client's organization | GitHub → the repository → Settings → Danger Zone → Delete (the client's org owner) |
| Invite developers | Repository invitations or collaborator access | Repository → Settings → Collaborators and teams → remove |
| Briefing files | One commit adding `CLAUDE.md` and `docs/PROJECT.md` | Revert the commit, or delete the files |
| Content model | Content types: `seoMetadata`, `page`, `navigation`, `siteSettings` | Contentful → Content model → each type → unpublish, then delete (only if no entries use it) |
| Connection | ByteFlow's record of the installation | Setup panel → **Disconnect**. Then the client uninstalls the app (the panel shows how) |

---

## E. Sandbox run (needs your explicit go-ahead in a Claude session)

1. With the settings from A4, but `ONBOARDING_ALLOW_CLIENT_ACCOUNTS` **unset**, create an onboarding for a test client with GitHub, Contentful and Claude Code.
2. Approve, then connect the sandbox organization and space.
3. Start setup. Record:
   - the repository URL;
   - the invitation;
   - the commit SHA;
   - the content type ids;
   - the GitHub organization's audit log showing the app.
4. Change the plan, approve again, and start again. **Every step should be adopted, with no duplicates.**
5. Change one field of `page` in Contentful by hand, approve again, and run. The step should be **blocked** and nothing overwritten.
6. Disconnect both. The next run should say "connect first". The run history is still there.

---

## F. Rotating the app keys

Connections store no key, so a rotation only changes env:

1. Generate a new key in the GitHub App or Contentful app settings. Both allow two keys at once.
2. Put the new base64 key in the droplet's `.env`, then `docker compose up -d`.
3. Check the **Server setup check**.
4. Delete the old key at the vendor.
