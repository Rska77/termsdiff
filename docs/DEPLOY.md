# Deploying TermsDiff

Nothing here is deployed yet. Deploy to **Studionet** first (chain 61999,
RPC `https://studio.genlayer.com/api`, web app https://studio.genlayer.com)
for the same reasons as any first GenLayer deployment: stable hosted
environment, no local setup, and it produces both a Studio import link and
an explorer address page as evidence.

## Steps (fewest taps)

1. Open https://studio.genlayer.com in the wallet's in-app browser and
   connect the wallet that should own the deployment. Network values if
   asked: chain 61999, RPC `https://studio.genlayer.com/api`, currency GEN.
2. Create a new contract, paste the whole of `contracts/termsdiff.py`
   including the `# { "Depends": ... }` header. Constructor takes no
   arguments. Deploy once and approve in the wallet.
3. Copy the contract address from the deployment result.
4. Smoke-test from Studio with a real pair:
   `snapshot("https://portal.genlayer.foundation/how-it-works/", false)`
   then `check("https://portal.genlayer.foundation/how-it-works/")` and
   `get_history(...)` on the same URL. The check should come back
   `NO_MATERIAL_CHANGE` or name exactly what differed between readings.
5. Send the address back so `CONFIG.contractAddress` in `frontend/app.js`,
   the README status section and the Portal draft can be filled with facts.

Do not deploy repeatedly if something errors; screenshot the error first.
