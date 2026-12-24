# Pictures

Every 3D picture in Underdoor was generated with Codex (its built-in image tool) from the prompts below, then trimmed and
converted to WebP. The vector logo `mark.svg` is drawn by hand and is the reference for the 3D one. The BNB Chain
mark comes from the logo on [bnbchain.org](https://www.bnbchain.org/en/brand-guidelines), the Nym mark from
[nymtech/nym](https://github.com/nymtech/nym/tree/develop/assets/logo). Their shapes and colours are not altered.

## Shared style, added to every object prompt

SHARED ART DIRECTION. Photorealistic premium 3D render, as if made in Blender Cycles for a top consumer-technology keynote. Physically based materials, soft global illumination, controlled studio rim light, real reflections and ambient occlusion. World: a quiet corridor at night, one heavy painted door, one warm line of light under it. Palette is strict: near-black green-tinted darkness (#060D0C), deep door green (#0F322E, #17453F, highlights #3F8A7D), warm light (#FFE08A core, #FFC93C falloff), off-white paper (#FDFEFC). No blue, no purple, no neon, no red. Calm, precise, expensive, a little cinematic. Not cartoon, not low-poly, not toy-like. Absolutely no readable text, letters, numbers, logos, brand names, watermarks, people, faces or hands.

## hero

Front page, first screen, and the header of the app.

Use case: photorealistic-natural
Asset type: full-bleed website hero background, very wide landscape, the widest size available (about 1536x1024 or wider).
Primary request: A monumental closed door seen straight on from the corridor floor, extremely close, so the door fills the ENTIRE width of the frame from left edge to right edge. No door frame, no wall, no handle in view: only two or three large recessed classical panels of heavy painted wood, cropped by the frame.
Composition: camera is centred, perfectly frontal and level, low to the ground, no tilt. The bottom edge of the door is one perfectly straight horizontal line across the full width at exactly 70 percent of the image height from the top. Below it is a thin gap about 2 percent of the image height, and warm light floods out of that gap. The lowest 28 percent of the image is polished dark floor (honed black-green stone with very fine texture) receiving the light: brightest right at the gap, falling off smoothly towards the camera into darkness at the bottom edge, with a soft vertical reflection. The upper 70 percent, the door, is calm and dark so that large white headline text can sit on it: low contrast, panel mouldings barely lit from below by the light bounce, fading to near-black at the top.
Materials: deep green satin lacquer over solid wood, faint brush texture, crisp bevelled mouldings that catch a hairline of warm bounce light on their lower edges; tiny dust motes glowing in the light close to the gap.
Constraints: the light line must be unbroken, straight, and horizontal from edge to edge. Nothing on the floor. No objects, no envelope, no shadow of feet. Symmetrical.

## inside

Front page, for projects.

Use case: photorealistic-natural
Asset type: full-bleed website section background, very wide landscape, the widest size available.
Primary request: The other side of the door. The inside of a calm, warmly lit room at night, camera low at floor level, looking at the bottom of a closed deep green panelled door across the full width of the frame. On the polished wooden floor in the right third lies one sealed off-white envelope that has just been slid in under the door, softly lit from a lamp out of frame. The dark gap under the door is a straight horizontal line across the frame. The left half is empty and dark enough to carry white headline text.
Constraints: no people, no furniture in the foreground, straight horizontal lines.

## icon

App icon and social card.

The attached image is our vector logo mark: a tall door panel, a pool of warm light on the floor in front of it, and a white note sliding out from under the door, seen lying flat on the light. Use the built-in image_gen tool to generate ONE image that renders this exact mark as a premium 3D app icon, then copy the result to ./icon.png in the current directory. Do not write code to draw it. Do not do anything else.

Use case: logo-brand
Asset type: 1024x1024 app icon and social avatar.
Primary request: Keep the geometry, proportions and layout of the attached mark precisely: a tall plain door slab with two softly rounded upper corners, a narrow dark gap, a flared trapezoid of light on the floor, and a plain white trapezoid note lying on the light, its top edge disappearing under the door. Render it as physical material.
Materials: the door is a thick slab of deep green translucent glass, polished bevelled edges, a crisp rim highlight along the top left, gentle internal refraction, liquid-glass quality like a modern system icon. The light pool is a glowing warm frosted-glass plate, brightest where it touches the door. The note is thick matte off-white paper with crisp edges and a soft dark contact shadow around it.
Composition: the mark fills about 70 percent of the square height, perfectly centred and frontal, on a full-bleed square of near-black green (#060D0C) with a faint warm glow behind the lower half. Full-bleed square corners, no rounded tile border.
Constraints: must read clearly at 32 pixels: bold simple shapes, no handle, no keyhole, no envelope flap, no extra details.

## envelope

The note that slides under the door.

Use case: product-mockup
Asset type: isolated 3D object for a website, 1024x1024, on a genuinely TRANSPARENT background with preserved alpha. One hero object, centred, fully visible, with at least 10 percent empty margin on every side. No floor plane, no backdrop, no large cast shadow.
Primary request: A single sealed paper envelope seen PERFECTLY FRONTAL and flat, like a top-down scan with no perspective at all: landscape rectangle, ratio about 3 to 2, edges exactly parallel to the image edges. The back of the envelope is shown, with a V-shaped flap closed over it.
Materials: thick off-white cotton paper with a faint tooth, crisp folds, a small round wax seal in deep door green (#17453F) with a plain smooth centre, thin green lining just visible along the flap edge. Warm light grazes it from the top edge.

## exposed

Front page, the problem.

Use case: product-mockup
Asset type: isolated 3D object for a website, 1024x1024, on a genuinely TRANSPARENT background with preserved alpha. One hero object, centred, fully visible, with at least 10 percent empty margin on every side. No floor plane, no backdrop, no large cast shadow.
Primary request: An ordinary mailed letter that gives its sender away. A crumpled plain envelope standing at a slight three-quarter angle, held by a small brass clip to a paper luggage tag on a string (the tag is blank), with one large human fingerprint pattern glowing in warm light across the paper. A thin glowing thread runs out of the envelope and loops back toward the viewer, like a trail that leads home.
Mood: quietly alarming, not horror.

## write

Step 1.

Use case: product-mockup
Asset type: isolated 3D object for a website, 1024x1024, on a genuinely TRANSPARENT background with preserved alpha. One hero object, centred, fully visible, with at least 10 percent empty margin on every side. No floor plane, no backdrop, no large cast shadow.
Primary request: Writing a report before it is sealed. A thick off-white sheet of paper floating at a gentle three-quarter tilt, covered with neat rows of plain dark green ink strokes that stand for lines of writing (simple solid bars, not letters), one of the bars underlined by warm glowing light. A modern fountain pen of deep green liquid glass and brushed brass rests across the lower right corner of the sheet, its nib touching the last line.

## same

Step 2, and the report view.

Use case: product-mockup
Asset type: isolated 3D object for a website, 1024x1024, on a genuinely TRANSPARENT background with preserved alpha. One hero object, centred, fully visible, with at least 10 percent empty margin on every side. No floor plane, no backdrop, no large cast shadow.
Primary request: Nine identical sealed off-white envelopes standing in a neat, evenly spaced row like records in an archive, three-quarter view from slightly above, held in a low tray of dark green lacquered metal. Every envelope is exactly the same size, colour and shape, with the same small dark green wax seal. Nothing marks one out from another. Warm light glows from below between them.

## mixnet

Step 3.

Use case: stylized-concept
Asset type: isolated 3D object for a website, 1024x1024, on a genuinely TRANSPARENT background with preserved alpha. One hero object, centred, fully visible, with at least 10 percent empty margin on every side. No floor plane, no backdrop, no large cast shadow.
Primary request: A mix network shown as a physical object. Five polished spheres of thick deep green glass in three loose layers, joined by slender brass tubes that cross one another. Inside the glass, warm points of light travel and change order from layer to layer, so that the path of one light cannot be followed. Compact, balanced sculpture, three-quarter view.

## chain

Step 4.

Use case: product-mockup
Asset type: isolated 3D object for a website, 1024x1024, on a genuinely TRANSPARENT background with preserved alpha. One hero object, centred, fully visible, with at least 10 percent empty margin on every side. No floor plane, no backdrop, no large cast shadow.
Primary request: A permanent public record shown as an object. Three heavy interlocking cubes of thick, clear, green-tinted glass in a rising diagonal row, joined by polished brass pins. One sealed off-white envelope is suspended inside each cube like an insect in amber, perfectly preserved, all three envelopes identical. Warm light refracts through the lower edges.

## key

Step 5, and the replies view.

Use case: product-mockup
Asset type: isolated 3D object for a website, 1024x1024, on a genuinely TRANSPARENT background with preserved alpha. One hero object, centred, fully visible, with at least 10 percent empty margin on every side. No floor plane, no backdrop, no large cast shadow.
Primary request: One key that opens one answer. A solid antique-proportioned key with a modern minimal bow: brushed warm brass shaft with a precise bit, and a rounded-rectangle bow of thick deep green liquid glass with a bevelled edge. Floating at a gentle diagonal, three-quarter view, crisp rim light.

## proof

Step 6, and the proof view.

Use case: product-mockup
Asset type: isolated 3D object for a website, 1024x1024, on a genuinely TRANSPARENT background with preserved alpha. One hero object, centred, fully visible, with at least 10 percent empty margin on every side. No floor plane, no backdrop, no large cast shadow.
Primary request: Proof of an earlier date. An opened off-white envelope standing upright with a blank folded sheet rising halfway out of it, and in front of it a thick round seal of deep green glass with a plain embossed check mark, rimmed with brushed brass. Warm light shines from inside the envelope onto the sheet.
