# Example floor plans

Valid plans to start from or learn the format from (a test keeps them valid).
See [docs/AI_SETUP.md](../../docs/AI_SETUP.md#the-model-in-two-minutes) for how
they're built and [docs/schema/plan.schema.json](../../docs/schema/plan.schema.json)
for the schema.

| File | |
| --- | --- |
| [studio.json](studio.json) | One floor, 7 × 4 m: living room, bathroom, bedroom. The smallest complete example. |
| [apartment.json](apartment.json) | A flat on the fourth floor (`elevation: 9`): open kitchen, L-shaped hall, two bedrooms, a balcony. |
| [demo-house.json](demo-house.json) | The demo's two-storey house with a garden (the same as `DEMO_PLAN` in `packages/shared/src/demoPlan.ts`). |

```bash
npm run thuis -- plan validate examples/plans/apartment.json
npm run thuis -- plan preview examples/plans/apartment.json --png --out apartment.png
```
