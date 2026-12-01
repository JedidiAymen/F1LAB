# Project Overdrive creative direction

Overdrive starts at `cf29edd` on `feat/overdrive-creative`. The original brief describes a reference collage, but no image attachment was present in the available conversation or workspace. The written visual direction and the public research below informed the work.

## Audit and directions

The four [baseline captures](overdrive/baseline/) were made in Chromium against the unchanged local Phase II site at 1440 × 900. They show the opening composition, the roster embedded in a race story, the theater's separate map and inspector, and the previous Follow view.

| Direction | Visual logic | Rendered board |
| --- | --- | --- |
| Tracklight | Offset photography, condensed track-signage typography, warm ivory, ink, and a lime interaction color. Driver identities act as race-number posters. The replay puts compact timing over an outdoor diorama. | [Tracklight](overdrive/concepts/tracklight.jpg) |
| Night Relay | Cool, floodlit broadcast world with full-image framing, a cinematic title treatment, and a high-contrast signal-blue control layer. | [Night Relay](overdrive/concepts/twin.jpg) |
| Race Folio | Collector's programme with monochrome archival framing, punched typography, a neutral material palette, and a restrained technical stage. | [Race Folio](overdrive/concepts/print.jpg) |

Tracklight is the production direction. Its opening can frame a recognizably motorsport image while leaving controls as real text. Saturated team colors reinforce change across profiles. The diorama can carry the filmic composition into replay while accurately labeling the scene as a reconstruction. [Rendered theater detail](overdrive/concepts/theater-detail.png) · [Prototype source](overdrive/concepts/studies.html)

Porsche's anniversary campaign uses color and photography to give individual designs distinct stories. Formula 1's driver index shows the value of individual driver and constructor identity. Bruno Simon's portfolio demonstrates how a self-contained Three.js world can give a website spatial character. These references were studied for composition, hierarchy, and interaction. The project assets are independently produced. [Porsche Newsroom](https://newsroom.porsche.com/en_PME/2023/company/porsche-75-years-dream-in-full-colour-visuals-33335.html) · [Formula 1 driver index](https://www.formula1.com/en/drivers) · [Bruno Simon](https://www.bruno-simon.com/)

## Visual and motion system

- Base palette is ink `#111920`, ivory `#f3efde`, lime `#dfff45`, soft leaf `#546248` and damp-asphalt `#243036`. Barlow Condensed drives display typography, and Geist keeps functional text readable.
- The opening image pushes into its diagonal frame on arrival. Race selection changes the visible composition and key color. Hover previews are reversible, and buttons persist the selected weekend for keyboard and touch users.
- Driver cards use recognizable team color and repeated numbers. The helmet is an original generic illustration and the car number and race information come from the selected event.
- Theater transitions concern camera and overlay presentation. The existing replay clock and committed frames remain the source of historical time. The car graphics and surroundings illustrate those frames.

## Original concept image provenance

This section describes the first creative checkpoint. The current fan pages use the licensed event photographs listed below.

| Asset | Origin | Use |
| --- | --- | --- |
| `/overdrive/hero.webp` | Built-in ImageGen, original unbranded wide photograph-style illustration | Homepage opening. Optimized to WebP. |
| `/overdrive/{monza,monaco,brazil}.webp` | Built-in ImageGen, original unbranded triptych split into separate square WebPs | Race-specific editorial previews. Lighting and surface conditions are part of the art. |
| `/overdrive/driver-helmet.webp` | Original generic helmet authored in Three.js, then rendered and trimmed to transparent WebP | Driver posters. No driver likeness, team livery, or logo. |

The hero prompt requested a low three-quarter angle on a generic ivory and acid-lime open-wheel car, an Italian circuit-inspired forest straight, golden afternoon backlight and panning blur. The triptych prompt requested separate generic open-wheel illustrations for a golden Italian forest straight, sapphire Monaco-inspired harbor architecture and a green São Paulo-inspired circuit in wet reflection. Both prompts excluded references to logos, real people and official liveries. The artwork depicts invented cars in illustrative scenes and is not an evidentiary source for a race.

Re-render the helmet using `node apps/web/scripts/render-overdrive-helmet.cjs /tmp/overdrive-helmet.png`, then `magick /tmp/overdrive-helmet.png -trim +repage -quality 90 apps/web/public/overdrive/driver-helmet.webp`. Geometry and lighting are original repository code using Three.js and RoomEnvironment. Circuit art is rendered from original project-authored shapes, surfaces and seeded scenery. Its provider-derived centerline and position data follow the existing [source contract](APEX_PHASE_II.md).

## Owner feedback revision

The second pass uses a full-bleed car image, two masked title lines, a timed diagonal rule, and a circuit trace that draws when the selected Grand Prix changes. The driver gallery shifts to a photographic starting grid. On hover and focus, the athlete image and number move together. Profile photography and the driver's number enter along the same direction. Reduced-motion settings suppress the staged movement.

Archive and the three event routes use the same editorial type and original event-specific car artwork. The new Constructors page pairs the recorded driver lineups with race results and links each driver back to their profile. The original generic helmet remains the fallback for any future entry without a cleared photo.

All 26 distinct driver identities in the three current replay rosters have real photographs, distributed as 26 local WebP files totaling about 1.06 MB. Each source page, author, Creative Commons license, original image caption, and modifications are recorded in the [photo manifest](../apps/web/public/overdrive/portraits/ATTRIBUTION.json) and exposed in the gallery and profiles. Photos were taken at various events and can show uniforms from another season.

## Event photography and motion revision

The production homepage, race picker, archive and Grand Prix guides use photographs from the represented weekends. The shots were resized, compressed to WebP, and framed for their containers. The in-product credit links to its source and reuse terms. The Monaco derivative remains under CC BY-SA 4.0. Its harbour view documents the event atmosphere. The two Monza shots show practice and qualifying, and the São Paulo shot shows the race. These photo uses preserve the dates and subjects documented by their photographers.

| Placement | Photographer | License and source |
| --- | --- | --- |
| Homepage opening | Eustace Bagge | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0) · [Max Verstappen in Monza practice, 6 September 2025](https://commons.wikimedia.org/wiki/File:Max_Verstappen_2025_Italian_Grand_Prix_FP3.jpg) |
| Monza cover | Eustace Bagge | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0) · [Lando Norris in Monza qualifying, 6 September 2025](https://commons.wikimedia.org/wiki/File:Lando_Norris_2025_Italian_Grand_Prix_qualifying.jpg) |
| Monaco cover | Gabriel Hutchinson Photography | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0) · [Monaco harbour on Grand Prix day, 28 May 2023](https://commons.wikimedia.org/wiki/File:Monaco_F1_2023.jpg) |
| São Paulo cover | Jonathan Borba | [Pexels License](https://www.pexels.com/license/) · [Ferrari at Interlagos, 3 November 2024](https://www.pexels.com/photo/rainy-formula-1-race-at-interlagos-circuit-29276547/) |

M-Sport's Dakar feature uses a vehicle-led introduction and scroll chapters, while Aston Martin's site brings editorial photography and related destinations together. M-Sport informed how the opening hands off to scrolling, and Aston Martin informed the transition from the driver's portrait to their story. F1LAB uses a diagonal image reveal, typography stagger and scroll depth from GSAP, with ordinary scrolling and immediate links. Motion animates the moving selection rule, cross-transition between race photos, gallery arrival and interactive driver spotlight. Constructor details pair the two recorded entrants in one enlarged panel and show the points recorded for each when available. [M-Sport Raptor](https://www.msport-raptor.com/) · [Ryze case note](https://www.ryzeagency.co.uk/news/ryze-wins-site-of-the-day-at-awwwards-for-m-sport-raptor-website/) · [Aston Martin F1](https://www.astonmartinf1.com/en-GB) · [Motion LayoutGroup](https://motion.dev/docs/react-layout-group) · [GSAP matchMedia](https://gsap.com/docs/v3/GSAP/gsap.matchMedia()/)
