# Media credits

The Login and Overview backgrounds use **one** real clip. Mission Control has no video.

| File(s) in `frontend/public/media` | What it is | Source | Creator | License |
|---|---|---|---|---|
| `flight-720.mp4`, `flight-720.webm`, `flight-1080.mp4`, `flight-1080.webm`, `poster-summit.jpg`, `poster-slope.jpg`, `poster-valley.jpg`, `overview-frames/` (194 WebP frames, 8 per second, 1280 px wide, plus `manifest.json`) | "[Drone Freestyle] Mountain Landscape With Snow", an FPV drone flight from a snowy summit with clouds, down a snow slope into a valley (24.4 s, 1920x1080, 29.97 fps, audio removed) | Downloaded by the project owner; the file's own metadata title is "[Drone Freestyle] Mountain Landscape With Snow \| Free Stock Footage \| Creative Common Video" and its artist/channel tag is "Free HD videos - no copyright". The download page URL was not recorded: **fill in the source URL here.** | **Fill in:** the name of the pilot/filmmaker is not in the file; only the uploader tag "Free HD videos - no copyright" is. | The uploader labels it "Creative Commons" / "no copyright". **Fill in the exact licence** (for example CC BY 4.0 needs the creator named) before this project is published; this file does not verify it. |
| `uav-cutout.webp`, `uav-cutout.png`, `uav-snow-scene.webp` | Photograph of a survey multirotor UAV standing on grass, shown in the Overview's bottom section. The green background was removed (chroma key with despill and a feathered edge) and the aircraft was composited onto a blurred, snow-graded frame from the clip above, with a soft ground shadow and snow haze. | **Supplied by the project owner** (original `media/uav.jpg`, which is a WebP file, 1024x683). | Not recorded. **Fill in the photographer/owner name** if it should be credited. | **Supplied by the project owner.** Fill in the licence or confirm the owner holds the rights before this project is published. |

The original footage is kept outside Git in `D:\TRINETRA\media` (ignored in `.gitignore`). The web versions were made with ffmpeg (H.264 and VP9, short keyframe interval for scrubbing, no audio, faststart); the total in `public/media` is about 38.9 MB (of which the 194-frame sequence is 8.8 MB). The footer shows a short credit line on the Overview and the Login page.

## Credit text shown on the pages (for the owner to confirm; nothing here was decided by the developer)

**Where each line is defined**

| Text on screen | Defined in | Shown on |
|---|---|---|
| `LOCAL SIMULATION BUILD 0.1` | `BUILD_LABEL` in `frontend/src/overviewText.ts` (line 7); the value follows `"version": "0.1.0"` in `frontend/package.json` | Overview (bottom section footer, `frontend/src/App.tsx` line 139) and the footer of every other page (`frontend/src/App.tsx` line 534) |
| `Footage: “Mountain Landscape With Snow”, Free HD videos · docs/MEDIA_CREDITS.md` | written directly in `frontend/src/App.tsx`, line 139 (Overview) and line 534 (other pages), in a `<span className="footage-credit">` | Overview and the footer of the other pages. A search of `frontend/src` found no `Footage:` line in the Login page's source (the Login page was not touched), although the paragraph above this section says the footer shows a credit on the Login page too: the owner should check that |

**Credit text to publish (owner to fill in the three placeholders, then tell the developer to replace the line above with it)**

> Footage: “[Drone Freestyle] Mountain Landscape With Snow” by **[CREATOR: owner to fill in]**, source **[SOURCE URL: owner to fill in]**, licence **[LICENCE: owner to fill in, for example CC BY 4.0 with the exact version]**.

| Placeholder | What is known | What the owner must supply |
|---|---|---|
| `[SOURCE URL]` | The download page URL was not recorded. | The page the clip was downloaded from. |
| `[CREATOR]` | Only the uploader tag "Free HD videos - no copyright" is in the file's metadata. | The name of the pilot or filmmaker, if the licence requires crediting. |
| `[LICENCE]` | The uploader says "Creative Commons" / "no copyright"; the exact licence is not stated. | The exact licence and version, and confirmation that it allows this use. |

The UAV photograph (`uav-snow-scene.webp`) is supplied by the project owner; its photographer and licence are also placeholders in the table above.
