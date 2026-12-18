# Itty Cleanimatics: project website

Final report website for our EECS C106A (Fall 2026) project: whole-body table wiping on the Hexfellow Maver X4, with Gradient Robotics.
Team 43: Bryan Huang, Eva Yao, Liam Imagawa, Varun Chakka.

Built with [Astro](https://astro.build) and [three.js](https://threejs.org). One page, `src/pages/index.astro`, covering the course's required sections: introduction, design, implementation, results, conclusion, team and additional materials.

## Develop

```bash
npm install
npm run dev      # http://localhost:4321/itty-cleanimatics/
npm run build    # static site in dist/
```

## Layout

- `src/components/`: page sections and interactive pieces. `RobotShowcase` is the scroll-driven 3D robot, `WipeBoard` is draw-and-wipe, `ReachDemo` is arm vs base reach, `SystemDiagram` is the pipeline, `Journey` is the project timeline.
- `src/scripts/`: client code for the robot (`robot.ts`), the whiteboard (`wipeboard.ts`), the reach demo (`reach.ts`), and reveal, autoplay and counters (`page.ts`).
- `src/data/`: robot part callouts (`robot.ts`) and which media goes in which slot (`media.ts`).
- `public/models/maver_x4.glb`: the robot model. It was exported from our MuJoCo scene and is grouped into base, lift, arms, grippers and head camera.
- `public/media/`: transcoded robot and simulation videos (each with a `.jpg` poster) and photos. The originals are in the team Drive folder.

## Deploy

Live at https://twistyyb.github.io/itty-cleanimatics/. Every push to `main` builds and publishes the site, so run `git pull` before you start and `npm run build` before you push.

## Do not change

`https://twistyyb.github.io/itty-cleanimatics/#arms` was submitted on the course form. Keep the repo name, `site` and `base` in `astro.config.mjs`, and the `arms` section id. `npm run build` fails if the last three change.
