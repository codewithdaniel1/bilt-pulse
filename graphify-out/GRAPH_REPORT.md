# Graph Report - bilt-pulse  (2026-12-12)

## Corpus Check
- 80 files · ~118,961 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 5 file(s) not represented in the graph (top: .woff2 2, .example 1, (none) 1)

## Summary
- 2941 nodes · 8225 edges · 170 communities (120 shown, 50 thin omitted)
- Extraction: 88% EXTRACTED · 12% INFERRED · 0% AMBIGUOUS · INFERRED: 1015 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `76e2fa56`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- app.js
- CustomerView.tsx
- ha
- n
- package.json
- s
- cn
- MerchantView.tsx
- dV
- CityMap.tsx
- merchant-directory.mjs
- Button
- fW
- Az
- store.ts
- _normalize
- setFromPoints
- constructor
- kz
- _onChangeCallback
- premultiply
- update
- server.mjs
- start
- ze
- orders.ts
- HttpError
- x2
- A6
- t
- lz
- dr
- fn
- _denormalize
- convertSRGBToLinear
- oo
- setPositions
- parse
- updateWorldMatrix
- validateInstanceId
- openStore
- App.tsx
- br
- oh
- at
- getPoint
- fz
- VI
- import-city.mjs
- _deactivateAction
- absellipse
- components.json
- ui-flows.test.mjs
- vz
- r
- devDependencies
- D
- isEmpty
- update
- zz
- r
- copyLinearToSRGB
- compilerOptions
- yz
- member-offers.mjs
- Frontend audit
- route.ts
- _fromTexture
- stopWarping
- readValue
- distanceToPoint
- fn
- t
- q2
- getValueSize
- Bilt Pulse
- ul
- scripts
- interpolate_
- hp
- Be
- ee
- setPositions
- rz
- pickup-orders.test.mjs
- updateProjectionMatrix
- CreateClipsFromMorphTargetSequences
- crossFadeFrom
- init
- ep
- Hj
- Merchant directory API
- JV
- Oz
- f6
- tailwindcss@^4.3.5
- _compileMaterial
- dl
- determinantAffine
- @types/three@^0.187.0
- destroy
- _getShaderStage
- getObjectByProperty
- removeChangeSubscriber
- vite
- measure
- vl
- toShapes
- toJSON
- fq
- dj
- dN
- O4
- compose
- class-variance-authority
- p1
- HW
- WV
- cross
- distanceTo
- N2
- extractRotation
- e4
- ui
- getAverageFrequency
- getContext
- getFilter
- getNormalMatrix
- getViewBounds
- ge
- oV
- pool
- d7
- la
- G0
- n9
- _setAdditiveIdentityNumeric
- setFromCoplanarPoints
- setFromCylindrical
- setFromSpherical
- sortInstanceNodePosition
- toNonIndexed
- updateMatrices
- g5
- shared.d.ts
- merchantLocations
- g7
- H9
- b
- bV
- pulse.mjs
- mb
- ke
- createDataTexture
- a
- l2
- applyMatrix4
- m7
- _h
- h
- measureViewportBox
- U4
- bW
- PV
- setFromVector3
- shift
- h3
- kq
- s1
- o3

## God Nodes (most connected - your core abstractions)
1. `dV()` - 210 edges
2. `t()` - 168 edges
3. `r()` - 152 edges
4. `constructor()` - 110 edges
5. `r()` - 87 edges
6. `s()` - 64 edges
7. `CustomerView()` - 58 edges
8. `n()` - 52 edges
9. `MerchantView()` - 50 edges
10. `dr()` - 49 edges

## Surprising Connections (you probably didn't know these)
- `Fetch from the frontend` --references--> `distanceMeters()`  [INFERRED]
  docs/merchant-directory-api.md → lib/pulse.mjs
- `createPulseServer()` --indirect_call--> `biltHqDirectory()`  [INFERRED]
  server.mjs → lib/merchant-directory.mjs
- `createPulseServer()` --indirect_call--> `biltHqLocalDirectory()`  [INFERRED]
  server.mjs → lib/merchant-directory.mjs
- `createPulseServer()` --indirect_call--> `chelseaDirectory()`  [INFERRED]
  server.mjs → lib/merchant-directory.mjs
- `getMemberBenefits()` --calls--> `HttpError`  [EXTRACTED]
  server.mjs → lib/pulse.mjs

## Import Cycles
- 2-file cycle: `web/src/components/MerchantTransactions.tsx -> web/src/views/MerchantView.tsx -> web/src/components/MerchantTransactions.tsx`

## Communities (170 total, 50 thin omitted)

### Community 0 - "app.js"
Cohesion: 0.00
Nodes (12): addChangeSubscriber(), al(), create(), df(), ed(), Jc(), Jq(), onChange() (+4 more)

### Community 1 - "CustomerView.tsx"
Cohesion: 0.05
Nodes (56): Prefs, DiscountFilter(), hasPhoto(), Photo(), benefitFor(), memberBenefits, MemberOffer, benefits (+48 more)

### Community 2 - "ha"
Cohesion: 0.11
Nodes (47): as(), ba(), bs(), ds(), aa(), ba(), da(), ea() (+39 more)

### Community 3 - "n"
Cohesion: 0.17
Nodes (41): ai(), bi(), ci(), di(), ei(), fi(), gi(), gr() (+33 more)

### Community 4 - "package.json"
Cohesion: 0.12
Nodes (17): dependencies, @modelcontextprotocol/sdk@1.32.2, clsx@^2.1.1, @react-three/drei@^10.7.9, tailwind-merge@^3.7.3, three@^0.187.0, engines, node (+9 more)

### Community 5 - "s"
Cohesion: 0.11
Nodes (34): bk(), c(), cn(), Hd(), hf(), it(), c(), l() (+26 more)

### Community 6 - "cn"
Cohesion: 0.10
Nodes (25): lucide-react, motion, react, defaults, isCategory(), loadPrefs(), Onboarding(), dismiss() (+17 more)

### Community 7 - "MerchantView.tsx"
Cohesion: 0.06
Nodes (63): MerchantBiltPanel(), MerchantTransactions(), biltHq, act(), emit(), getState(), lastText, listeners (+55 more)

### Community 8 - "dV"
Cohesion: 0.14
Nodes (40): bo(), dV(), a(), an(), at(), bn(), cn(), dn() (+32 more)

### Community 9 - "CityMap.tsx"
Cohesion: 0.07
Nodes (43): buildTile(), buildTileGeometry(), decode(), signedArea(), tileGeometry, tileOrder(), buildingMaterial, Buildings() (+35 more)

### Community 10 - "merchant-directory.mjs"
Cohesion: 0.08
Nodes (50): biltMerchantName(), matchBiltRestaurant(), merchantStreet(), normalizeMerchantText(), geocodeMetroAddress(), matchCensusAddress(), metroAddress(), stateCode() (+42 more)

### Community 11 - "Button"
Cohesion: 0.11
Nodes (29): radix-ui, AccountValue(), ConnectedAccounts(), CustomerSettings(), sample, CustomerShop, CustomerShops(), SidebarAccounts() (+21 more)

### Community 12 - "fW"
Cohesion: 0.15
Nodes (16): AW(), cW(), dW(), fW(), IW(), jW(), kW(), lW() (+8 more)

### Community 13 - "Az"
Cohesion: 0.15
Nodes (33): Az(), A(), ae(), b(), C(), ce(), D(), de() (+25 more)

### Community 14 - "store.ts"
Cohesion: 0.07
Nodes (39): menu, menuCategories, MenuItem, MIN_ITEM_MARGIN, cancelReservation(), clearOrderHistory(), commit(), DAY_NAMES (+31 more)

### Community 15 - "_normalize"
Cohesion: 0.22
Nodes (11): applyMatrix3(), applyNormalMatrix(), _normalize(), setComponent(), setW(), setX(), setXY(), setXYZ() (+3 more)

### Community 16 - "setFromPoints"
Cohesion: 0.32
Nodes (8): computeTangents(), computeVertexNormals(), getAttribute(), moveTo(), normalizeNormals(), setAttribute(), setColors(), setFromPoints()

### Community 17 - "constructor"
Cohesion: 0.10
Nodes (31): clone(), constructor(), at(), c(), ct(), dt(), _e(), ft() (+23 more)

### Community 18 - "kz"
Cohesion: 0.11
Nodes (14): kz(), ae(), B(), ce(), de(), fe(), he(), i() (+6 more)

### Community 19 - "_onChangeCallback"
Cohesion: 0.07
Nodes (31): angleTo(), clampLength(), conjugate(), divideScalar(), dot(), fromArray(), fromBufferAttribute(), invert() (+23 more)

### Community 20 - "premultiply"
Cohesion: 0.29
Nodes (8): center(), multiply(), multiplyMatrices(), multiplyQuaternions(), premultiply(), rotate(), scale(), translate()

### Community 21 - "update"
Cohesion: 0.11
Nodes (23): attach(), componentDidMount(), componentDidUpdate(), connect(), disconnect(), dispatchEvent(), dispose(), _getHandJoint() (+15 more)

### Community 22 - "server.mjs"
Cohesion: 0.11
Nodes (31): buildStagingCheckoutRequest(), lookupBiltRestaurant(), startMemberConnect(), catchMenu, createPulseServer(), applyStatus(), customerLocation(), getMemberBenefits() (+23 more)

### Community 23 - "start"
Cohesion: 0.20
Nodes (24): addListeners(), cancel(), cm(), endPanSession(), fm(), getAxisMotionValue(), getDelta(), getElapsedTime() (+16 more)

### Community 24 - "ze"
Cohesion: 0.23
Nodes (27): ao(), be(), co(), g(), ge(), h(), io(), je() (+19 more)

### Community 25 - "orders.ts"
Cohesion: 0.14
Nodes (28): ApproachSharing(), CustomerApproaches(), IncomingOrders(), PriceSlider(), currency, money(), time, fromScene() (+20 more)

### Community 26 - "HttpError"
Cohesion: 0.14
Nodes (26): checkBiltCardLimit(), checkBiltOffers(), checkBiltPoints(), createCheckoutClient(), auth(), call(), send(), forOrder() (+18 more)

### Community 27 - "x2"
Cohesion: 0.10
Nodes (21): Ay(), By(), C2(), d2(), E2(), G2(), h2(), ky() (+13 more)

### Community 28 - "A6"
Cohesion: 0.24
Nodes (13): A6(), b(), f(), g(), h(), m(), p(), v() (+5 more)

### Community 29 - "t"
Cohesion: 0.04
Nodes (91): ac(), bc(), Bd(), bh(), bi(), g(), h(), m() (+83 more)

### Community 31 - "dr"
Cohesion: 0.13
Nodes (45): ad(), cf(), ar(), bt(), cr(), d(), dr(), dt() (+37 more)

### Community 32 - "fn"
Cohesion: 0.10
Nodes (49): _8(), A8(), B8(), bx(), cx(), g(), d8(), ex() (+41 more)

### Community 33 - "_denormalize"
Cohesion: 0.33
Nodes (6): _denormalize(), getComponent(), getW(), getX(), getY(), getZ()

### Community 35 - "oo"
Cohesion: 0.08
Nodes (54): ao(), canReadNow(), complete(), Ze(), Di(), dm(), eu(), fi() (+46 more)

### Community 36 - "setPositions"
Cohesion: 0.22
Nodes (14): applyBoneTransform(), computeBoundingBox(), computeBoundingSphere(), _computeIntersections(), EA(), getBoundingBoxAt(), getBoundingSphereAt(), getMatrixAt() (+6 more)

### Community 37 - "parse"
Cohesion: 0.13
Nodes (18): bindLightTargets(), bindSkeletons(), createMaterialFromType(), parse(), i(), r(), parseAnimations(), parseAsync() (+10 more)

### Community 38 - "updateWorldMatrix"
Cohesion: 0.15
Nodes (14): getWorldDirection(), getWorldPosition(), getWorldQuaternion(), getWorldScale(), localToWorld(), lookAt(), translateOnAxis(), translateX() (+6 more)

### Community 39 - "validateInstanceId"
Cohesion: 0.09
Nodes (23): addGeometry(), addInstance(), deleteGeometry(), deleteInstance(), getColorAt(), getGeometryIdAt(), getGeometryRangeAt(), getVisibleAt() (+15 more)

### Community 40 - "openStore"
Cohesion: 0.09
Nodes (25): integer(), locationLifetime, openStore(), attachCheckout(), completeDemo(), customerView(), deleteOffer(), distanceFor() (+17 more)

### Community 41 - "App.tsx"
Cohesion: 0.16
Nodes (18): App(), Mark(), nav, Toast(), ToastMessage, emit(), handleAppNavigation(), listeners (+10 more)

### Community 42 - "br"
Cohesion: 0.18
Nodes (26): Du(), ae(), br(), ca(), ce(), ct(), de(), ee() (+18 more)

### Community 43 - "oh"
Cohesion: 0.12
Nodes (22): ah(), Ch(), dh(), et(), fh(), G(), Gh(), hh() (+14 more)

### Community 44 - "at"
Cohesion: 0.05
Nodes (44): after(), at(), b2(), before(), clear(), closestPointToPoint(), closestPointToPointParameter(), delete() (+36 more)

### Community 45 - "getPoint"
Cohesion: 0.13
Nodes (20): bj(), computeFrenetFrames(), extractPoints(), getCurveLengths(), getLength(), getLengths(), getPoint(), getPointAt() (+12 more)

### Community 46 - "fz"
Cohesion: 0.24
Nodes (7): fz(), c(), l(), o(), s(), pz(), t()

### Community 47 - "VI"
Cohesion: 0.24
Nodes (18): VI(), b(), c(), d(), E(), f(), g(), h() (+10 more)

### Community 48 - "import-city.mjs"
Cohesion: 0.11
Nodes (12): body, meta, out, reach, shop, source, tiles, { origin, shop, reach } (+4 more)

### Community 49 - "_deactivateAction"
Cohesion: 0.14
Nodes (18): _activateAction(), _addInactiveAction(), _addInactiveBinding(), _bindAction(), clipAction(), _deactivateAction(), existingAction(), _isActiveAction() (+10 more)

### Community 50 - "absellipse"
Cohesion: 0.40
Nodes (5): absarc(), absellipse(), arc(), ellipse(), lineTo()

### Community 51 - "components.json"
Cohesion: 0.12
Nodes (16): aliases, components, hooks, lib, ui, utils, iconLibrary, rsc (+8 more)

### Community 52 - "ui-flows.test.mjs"
Cohesion: 0.20
Nodes (5): react-dom@^19.3.1, react-dom, row, state, storage

### Community 53 - "vz"
Cohesion: 0.33
Nodes (5): hz(), mz(), vz(), s(), _z()

### Community 54 - "r"
Cohesion: 0.26
Nodes (16): b(), c(), E(), fo(), ma(), mo(), nt(), qe() (+8 more)

### Community 55 - "devDependencies"
Cohesion: 0.12
Nodes (17): devDependencies, earcut@^3.2.4, lucide-react@^1.91.0, motion@^15.0.2, radix-ui@^1.8.4, react@^19.3.1, @react-three/fiber@^9.8.2, @types/earcut@^3.0.0 (+9 more)

### Community 56 - "D"
Cohesion: 0.14
Nodes (25): af(), Cd(), forEach(), id(), Kd(), lt(), md(), nt() (+17 more)

### Community 57 - "isEmpty"
Cohesion: 0.14
Nodes (20): addGroup(), addLevel(), copy(), expandByObject(), expandByPoint(), getBoundingBox(), getBoundingSphere(), getCenter() (+12 more)

### Community 58 - "update"
Cohesion: 0.06
Nodes (43): addValue(), bind(), bindValue(), createPanHandlers(), _D(), dirty(), flush(), getDefaultValue() (+35 more)

### Community 59 - "zz"
Cohesion: 0.32
Nodes (11): zz(), c(), d(), f(), g(), h(), l(), m() (+3 more)

### Community 60 - "r"
Cohesion: 0.07
Nodes (46): addEventListener(), Ag(), am(), bp(), C(), containsPoint(), dg(), E() (+38 more)

### Community 62 - "compilerOptions"
Cohesion: 0.14
Nodes (13): compilerOptions, isolatedModules, jsx, lib, module, moduleResolution, noEmit, paths (+5 more)

### Community 63 - "yz"
Cohesion: 0.22
Nodes (3): bz(), n(), yz()

### Community 64 - "member-offers.mjs"
Cohesion: 0.26
Nodes (12): biltLink(), bodyFields, limitText(), linkFields, normalizeKey(), readField(), sectionName(), summarizeMemberOffers() (+4 more)

### Community 65 - "Frontend audit"
Cohesion: 0.20
Nodes (9): Fixed findings, Follow-up: merchant visibility and vertical focus, Frontend audit, Implementation integrity, P1: Large initial frontend payload, P2: Live interaction verification is incomplete, P2: Preview accounts and live membership have different state sources, Remaining findings (+1 more)

### Community 66 - "route.ts"
Cohesion: 0.31
Nodes (8): build(), Graph, MinHeap, nearest(), pace(), Walk, walkingRoute(), walkMinutesFrom()

### Community 67 - "_fromTexture"
Cohesion: 0.24
Nodes (12): _allocateTarget(), _applyPMREM(), _blur(), fromCubemap(), fromEquirectangular(), fromScene(), _fromTexture(), _getSourceTarget() (+4 more)

### Community 68 - "stopWarping"
Cohesion: 0.17
Nodes (12): reset(), setDuration(), setEffectiveTimeScale(), setEffectiveWeight(), _setEndings(), stopFading(), stopWarping(), syncWith() (+4 more)

### Community 69 - "readValue"
Cohesion: 0.67
Nodes (3): getBaseTargetFromProps(), readValue(), setBaseTarget()

### Community 70 - "distanceToPoint"
Cohesion: 0.22
Nodes (10): clampPoint(), distanceSqToPoint(), distanceToPoint(), distanceToSphere(), intersectLine(), intersectsLine(), intersectsObject(), intersectsSphere() (+2 more)

### Community 71 - "fn"
Cohesion: 0.12
Nodes (25): Ab(), BB(), e8(), fb(), fn(), Gb(), i8(), Ib() (+17 more)

### Community 72 - "t"
Cohesion: 0.10
Nodes (27): add(), addViewTransitionFinishedListener(), au(), B4(), Bg(), co(), cs(), Cu() (+19 more)

### Community 73 - "q2"
Cohesion: 0.67
Nodes (3): q2(), t4(), z2()

### Community 74 - "getValueSize"
Cohesion: 0.25
Nodes (8): getValueSize(), InterpolantFactoryMethodBezier(), InterpolantFactoryMethodDiscrete(), InterpolantFactoryMethodLinear(), InterpolantFactoryMethodSmooth(), optimize(), trim(), validate()

### Community 75 - "Bilt Pulse"
Cohesion: 0.20
Nodes (9): Bilt Pulse, Bilt staging, Frontend, Run locally, Status, Tests, Verify Checkout and run the integrated flow, Verify Member MCP on its own (+1 more)

### Community 76 - "ul"
Cohesion: 0.33
Nodes (8): ma(), ul(), c(), d(), f(), l(), p(), s()

### Community 77 - "scripts"
Cohesion: 0.25
Nodes (8): scripts, build, check:checkout, dev, import:city, start, test, typecheck

### Community 78 - "interpolate_"
Cohesion: 0.40
Nodes (6): bN(), copySampleValue_(), evaluate(), getSettings_(), interpolate_(), intervalChanged_()

### Community 80 - "Be"
Cohesion: 0.23
Nodes (11): B(), Be(), ce(), He(), le(), oe(), se(), u() (+3 more)

### Community 81 - "ee"
Cohesion: 0.23
Nodes (14): de(), ee(), et(), f(), fe(), I(), ie(), me() (+6 more)

### Community 82 - "setPositions"
Cohesion: 0.33
Nodes (6): fromEdgesGeometry(), fromLine(), fromLineSegments(), fromMesh(), fromWireframeGeometry(), setPositions()

### Community 83 - "rz"
Cohesion: 0.11
Nodes (23): cz(), g(), h(), m(), p(), y(), ez(), nz() (+15 more)

### Community 85 - "updateProjectionMatrix"
Cohesion: 0.29
Nodes (7): clearViewOffset(), getFilmHeight(), getFilmWidth(), getFocalLength(), setFocalLength(), setViewOffset(), updateProjectionMatrix()

### Community 87 - "crossFadeFrom"
Cohesion: 0.33
Nodes (6): crossFadeFrom(), fadeIn(), fadeOut(), halt(), _scheduleFading(), warp()

### Community 88 - "init"
Cohesion: 0.67
Nodes (3): calculateInverses(), fromJSON(), init()

### Community 89 - "ep"
Cohesion: 0.09
Nodes (38): Ar(), Br(), Cr(), dd(), dr(), ep(), Er(), fd() (+30 more)

### Community 90 - "Hj"
Cohesion: 0.25
Nodes (8): Gj(), Hj(), Jj(), Kj(), qj(), triangulate(), Uj(), zj()

### Community 91 - "Merchant directory API"
Cohesion: 0.29
Nodes (6): Fetch from the frontend, Handle status in the UI, Local setup, Merchant directory API, Response, Scope and verification

### Community 92 - "JV"
Cohesion: 0.50
Nodes (5): JV(), qV(), removeChildFromContainer(), xB(), ZB()

### Community 93 - "Oz"
Cohesion: 0.60
Nodes (5): Oz(), b(), v(), x(), y()

### Community 94 - "f6"
Cohesion: 0.50
Nodes (4): f6(), N6(), p6(), u3()

### Community 96 - "_compileMaterial"
Cohesion: 0.67
Nodes (3): compileCubemapShader(), compileEquirectangularShader(), _compileMaterial()

### Community 97 - "dl"
Cohesion: 0.09
Nodes (52): bf(), bm(), bu(), D(), dl(), dp(), es(), ga() (+44 more)

### Community 98 - "determinantAffine"
Cohesion: 0.67
Nodes (3): decompose(), determinantAffine(), extractBasis()

### Community 101 - "_getShaderStage"
Cohesion: 0.67
Nodes (3): getFragmentShaderStage(), _getShaderStage(), getVertexShaderStage()

### Community 102 - "getObjectByProperty"
Cohesion: 0.67
Nodes (3): getObjectById(), getObjectByName(), getObjectByProperty()

### Community 104 - "vite"
Cohesion: 0.25
Nodes (6): @tailwindcss/vite@^4.3.5, vite@^8.4.2, @vitejs/plugin-react@^6.3.1, @tailwindcss/vite, vite, @vitejs/plugin-react

### Community 105 - "measure"
Cohesion: 0.67
Nodes (3): measure(), measureEndState(), measureInitialState()

### Community 106 - "vl"
Cohesion: 0.11
Nodes (26): aa(), Ai(), an(), be(), bl(), ca(), cp(), ct() (+18 more)

### Community 107 - "toShapes"
Cohesion: 1.00
Nodes (3): toShapes(), e(), t()

### Community 108 - "toJSON"
Cohesion: 0.29
Nodes (4): getHex(), getHexString(), toArray(), toJSON()

### Community 109 - "fq"
Cohesion: 0.47
Nodes (6): dq(), fq(), pq(), _q(), vq(), yq()

### Community 110 - "dj"
Cohesion: 0.40
Nodes (4): Cj(), dj(), Ej(), wj()

### Community 112 - "O4"
Cohesion: 0.18
Nodes (8): a2(), B9(), a(), g4(), j4(), k4(), O4(), q4()

### Community 115 - "p1"
Cohesion: 0.67
Nodes (3): f1(), m1(), p1()

### Community 116 - "HW"
Cohesion: 0.40
Nodes (5): HW(), Ig(), RW(), VW(), zW()

### Community 117 - "WV"
Cohesion: 0.50
Nodes (4): appendChildToContainer(), GV(), kV(), WV()

### Community 120 - "N2"
Cohesion: 0.67
Nodes (3): M2(), N2(), P2()

### Community 129 - "ge"
Cohesion: 0.50
Nodes (4): ge(), Ke(), qe(), ve()

### Community 130 - "oV"
Cohesion: 1.00
Nodes (3): aV(), oV(), sV()

### Community 135 - "n9"
Cohesion: 0.50
Nodes (4): f4(), n9(), R9(), s4()

### Community 148 - "b"
Cohesion: 0.11
Nodes (17): b(), em(), ff(), Gp(), Gt(), h(), If(), im() (+9 more)

### Community 149 - "bV"
Cohesion: 0.67
Nodes (3): bV(), EB(), yV()

### Community 150 - "pulse.mjs"
Cohesion: 0.17
Nodes (8): bands, createDemoCustomers(), insideRing(), isOnDemoLand(), streetLocations(), merchantLocations, mile, openWorkspace()

### Community 152 - "ke"
Cohesion: 0.67
Nodes (3): De(), ke(), Oe()

### Community 154 - "a"
Cohesion: 0.21
Nodes (12): a(), ae(), ie(), L(), ne(), re(), te(), z() (+4 more)

### Community 156 - "applyMatrix4"
Cohesion: 0.20
Nodes (12): applyAxisAngle(), applyEuler(), applyMatrix(), applyMatrix4(), applyQuaternion(), coplanarPoint(), project(), rotateOnAxis() (+4 more)

### Community 159 - "h"
Cohesion: 0.42
Nodes (9): g(), h(), j(), k(), l(), m(), p(), re() (+1 more)

### Community 162 - "bW"
Cohesion: 0.67
Nodes (3): bW(), xW(), yW()

### Community 166 - "h3"
Cohesion: 0.67
Nodes (3): g3(), h3(), y3()

### Community 168 - "kq"
Cohesion: 0.05
Nodes (70): A(), A_(), AK(), Bq(), cg(), cK(), de(), V() (+62 more)

### Community 173 - "o3"
Cohesion: 0.50
Nodes (4): a3(), o3(), s3(), x3()

## Knowledge Gaps
- **1 isolated node(s):** `merchantLocations`
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 755 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **50 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `startTime()` connect `openStore` to `app.js`?**
  _High betweenness centrality (0.372) - this node is a cross-community bridge._
- **Are the 24 inferred relationships involving `dV()` (e.g. with `an()` and `bn()`) actually correct?**
  _`dV()` has 24 INFERRED edges - model-reasoned connections that need verification._
- **What connects `merchantLocations` to the rest of the system?**
  _1 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `app.js` be split into smaller, more focused modules?**
  _Cohesion score 0.004608294930875576 - nodes in this community are weakly interconnected._
- **Why does `merchantLocations` connect `pulse.mjs` to `CustomerView.tsx`, `merchant-directory.mjs`, `server.mjs`, `MerchantView.tsx`?**
  _High betweenness centrality (0.151) - this node is a cross-community bridge._
- **Are the 108 inferred relationships involving `t()` (e.g. with `add()` and `af()`) actually correct?**
  _`t()` has 108 INFERRED edges - model-reasoned connections that need verification._
- **Should `CustomerView.tsx` be split into smaller, more focused modules?**
  _Cohesion score 0.051106639839034206 - nodes in this community are weakly interconnected._