# Frontend tests (WebRTC/UI behavior)

Browser E2E tests (Playwright) for the room app (`2gether-watch/ClientApp`, served at `/room/{id}`)
and the homepage. Multi-peer tests open several browser contexts that talk through the real
WebSocket relay; runtime state is read through `window.room2`.

- `e2e/room.spec.js`: joining, camera, video sync, autoplay policy, reconnects, phone layout, funnel events.
- `e2e/home.spec.js`: the homepage and "start a room with a video".

## Install

```bash
cd frontend-tests
npm install
npx playwright install chromium
```

## Run Browser E2E Tests

The Playwright config starts the app from source via `dotnet run`.

```bash
cd frontend-tests
npm run test:e2e
```

## Run Headed / Debug

Use these when diagnosing flaky behavior locally.

```bash
cd frontend-tests
npm run test:e2e:headed
npm run test:e2e:debug
```

## Notes

- E2E runs in a real browser runtime and does not stub CDN scripts.
- Chromium uses fake camera/mic flags so no physical camera is required.
- `webServer.reuseExistingServer` is disabled to keep CI runs deterministic.
- Existing backend xUnit tests remain unchanged in `2gether-watch.Tests`.

