# SpineCare BioLab mobile

A local-first React Native app for operator-assisted standing photos, landmark observations, separate phone-inclinometer readings and PDF reports. The Svelte app in the repository root builds independently.

## Development

Use Node.js 22 LTS or 24 LTS and npm. This app uses Expo SDK 54, React Native 0.81 and the New Architecture. Xcode 26 is required for native Liquid Glass; unsupported systems and Reduce Transparency use solid surfaces.

```sh
cd mobile
npm ci
npm run check
npm run ios
```

`npm run ios` generates the ignored native project and builds an Expo development client. An iOS simulator build does not need distribution signing or an Apple Developer membership. For subsequent JavaScript edits, use `npm start`. Rebuild after native dependency or app configuration changes. Expo Go is not the delivery target.

Use a physical iPhone to check rear-camera capture, photo orientation, gesture marking, motion sensing and haptics. Enable camera and motion access when prompted. No photo-library permission or import flow is used. Capture permission denial and sensor unavailability have explicit recovery states.

## Measurements and data

Five marks are stored in original image coordinates. Pinch and pan affect presentation only. Standing measurements are descriptive percentages of the C7-to-lower-back reference length, not clinical angles. Subject-left is image-left in the unmirrored rear-camera photo.

The separate motion test uses fused device-motion gravity, a level-surface calibration and a two-second steady window. It rejects motion, excessive cross-axis tilt, interrupted samples and readings outside its placement envelope. Each next region requires detected lifting/tilting and explicit repositioning. The timing and tolerance constants are engineering safeguards, not clinically validated accuracy limits. Phone contact, placement and repeatability need physical-device evaluation.

Photos and assessment metadata are stored in the app sandbox. The system may include them in device backups. Reports are generated into the app cache, previewed as PDFs and shared only through the native share sheet. Settings deletes local assessment photos, metadata and cached reports; copies already shared elsewhere remain outside the app.

The app does not assign scoliosis diagnoses, clinical severity bands or Cobb-angle estimates. Movement videos open in YouTube and require a connection; assessment capture and report creation do not use a backend.

## Checks

`npm run check` runs strict TypeScript and deterministic geometry/motion tests. `npx expo install --check` checks SDK dependency alignment. `npx expo export --platform ios` verifies the JavaScript bundle without native compilation. Generated native projects, build products, credentials and local notes are ignored.
