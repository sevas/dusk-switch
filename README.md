# Dusk Switch

A small Firefox extension that makes every website dark.

- **Native first:** tells sites you prefer dark mode, so sites with their own dark theme use it.
- **CSS fallback:** if a page still renders light, it gives backgrounds, text and borders dark versions of their own colours. Images and videos are only dimmed, never recoloured.
- **Per-site toggle:** turn the fallback off for any site from the toolbar popup.
- **Schedule:** optionally only run between two times, e.g. 19:00–07:00.

Requires Firefox 140 or later (142 on Android).

## Screenshots

| | Without | With Dusk Switch |
|---|---|---|
| **Site with a native dark theme** (GitHub switches to its own) | ![GitHub, light](docs/github-before.png) | ![GitHub, native dark](docs/github-after.png) |
| **Site without one** (Hacker News gets the CSS fallback) | ![Hacker News, light](docs/hn-before.png) | ![Hacker News, darkened](docs/hn-after.png) |

The toolbar popup, with the per-site toggle and the schedule:

![Popup](docs/popup.png)

## Try it

1. Open `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on…** and pick `manifest.json`.

It stays loaded until Firefox restarts.

## Install permanently

Regular Firefox only installs signed extensions. Sign it for your own use (unlisted) with
[API keys from addons.mozilla.org](https://addons.mozilla.org/developers/addon/api/key/):

```sh
npx web-ext sign --channel=unlisted --api-key=YOUR_KEY --api-secret=YOUR_SECRET
```

Then install the `.xpi` from `web-ext-artifacts/` via `about:addons` → gear → **Install Add-on From File…**.
Increase `version` in `manifest.json` before signing again.

## Releasing to addons.mozilla.org

[A GitHub Action](.github/workflows/publish.yml) submits each tagged version to AMO, waits for Mozilla to sign it,
and creates a GitHub release with the signed `.xpi` attached. Listing details for the first submission come from
[amo-metadata.json](amo-metadata.json).

1. Add repo secrets `AMO_API_KEY` and `AMO_API_SECRET` ([get keys](https://addons.mozilla.org/developers/addon/api/key/)).
2. Bump `version` in `manifest.json`, commit, then tag and push: `git tag v1.0.1 && git push --tags`.

## Test

Checks real pixels in headless Firefox (set `FIREFOX` if it isn't in the default Windows location):

```sh
npm i --no-save puppeteer pngjs
node test.js
```

## Limitations

- Pages stay plain dark until they can be judged: usually a moment, at most about 1.5 seconds once content starts arriving.
- Darkness is judged from background colours at 25 points on screen, so a page mostly covered by background images can be misjudged.
- Dark logos and icons that are image files are turned light when they're small, see-through and have few colours. Others can be hard to see, because images are otherwise only dimmed.
- Text editors inside a frame stay light, so that nothing of the extension ends up in what you write.
- Images set as CSS backgrounds keep their colours but aren't dimmed.
- Turning a site off only disables the CSS fallback; sites with native dark mode still follow the global setting.
- The schedule is checked once a minute.

## License

MIT, see [LICENSE](LICENSE).
