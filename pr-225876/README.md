Control UI proof for openclaw/openclaw#225876 at 6a58f0852484. All chat content is synthetic.

1. Build the repo at that head (`pnpm build`), and the Control UI of its merge base 5c9bb25daaa5 (`pnpm ui:build`).
2. `PORT=38930 node provider.mjs`: a local OpenAI Responses stand-in.
3. Start the built Gateway with `openclaw.json`, an empty `OPENCLAW_STATE_DIR` and `OPENCLAW_SKIP_CHANNELS=1`.
4. From the repo root, with `OC=$PWD`:
   `node --import tsx seed.mts "Is the release ready?" "Yes. All release checks passed."`
   `node --import tsx seed.mts "Plain question: how is the build?" "Model answer: the build is green."`
5. `openclaw automations add --name nightly --at 2s --session isolated --session-key agent:main:main --message "Write the nightly summary." --announce`
6. `PROOF_OUT=<dir> node --import tsx read.mts head`, then restart the Gateway on the same state with the base Control UI and run `read.mts base`.
