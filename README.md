# Proof for openclaw/openclaw#229190

Two isolated Gateways (current `main` and the fix), each with a throwaway state directory, trusted-proxy sign-in and the same invented list: 60 pins in 4,081 bytes, 59 of them for sessions that no longer exist. Chromium opens the Control UI, right-clicks "Launch checklist" and chooses **Pin session**. A second, empty browser then signs in as the same person. The scripts are `seed.mts` and `drive.mjs`; run `node drive.mjs before CHECKOUT PORT` after `pnpm build`.
