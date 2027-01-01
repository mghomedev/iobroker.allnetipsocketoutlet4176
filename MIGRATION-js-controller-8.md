# Migration to js-controller 8 / Node.js 24 (version 0.0.9)

Branch `mghomedevMigrationJsController8`, created on 2027-01-01 from `master`
(commit `5bab854`, version 0.0.8).

## Summary

The adapter code of 0.0.8 still ran on js-controller 8, but it could not be
installed from npm and it filled the log with deprecation messages. Version
0.0.9 fixes both. Object ids, object definitions and the values written to the
states are unchanged.

## Why the adapter stopped running

- The packages published on npm (0.0.7 and 0.0.8) contain only `build/` and
  `src/`. `io-package.json` and `admin/` were missing from `files` in
  `package.json`.
- Until 2027-01-01 the missing files had been copied into
  `node_modules/iobroker.allnetipsocketoutlet4176` by hand.
- During the upgrade to js-controller 8, npm re-installed the dependencies of
  the ioBroker folder and replaced the adapter with the package from npm.
  ioBroker then could not start it:
  `Cannot find .../iobroker.allnetipsocketoutlet4176/io-package.json`.

## What changed

| Area | Change | Reason |
|---|---|---|
| `package.json` `files` | added `admin/` and `io-package.json` | the package must contain them to be installable |
| `src/main.ts` | `createState`/`createChannel` replaced by the helpers `ensureState`/`ensureChannel`, built on `setObjectNotExistsAsync` and `setStateAsync` | js-controller 8 logs `Method "createState" is deprecated` for every call |
| `src/main.ts` | `module.parent` replaced by `require.main !== module` | `module.parent` is deprecated in Node.js |
| `src/main.ts`, `src/lib/allnetipsocketoutlet4176.ts` | `substr` replaced by `substring`; unused imports of `punycode` and `util.isNullOrUndefined` removed | deprecated in JavaScript / Node.js |
| `io-package.json` | version 0.0.9 (was still 0.0.2), news entry | ioBroker showed 0.0.2 as the adapter version |
| `package.json`, `README.md` | version 0.0.9, changelog, install instructions | new release |

### Effect in the log

Measured with three instances (two ALL4176, one ALL3419) on js-controller 8.0.2:

| | 0.0.8 | 0.0.9 |
|---|---|---|
| log lines at start | 232 | 21 |
| `deprecated` messages at start | 211 | 0 |
| `deprecated` messages per timer tick, device without actors | 31 | 0 |

### What stayed the same

- The same 212 states exist, with the same ids.
- At start 0.0.9 writes exactly the states 0.0.8 wrote. A sensor without a
  numeric reading, a sensor without a unit and an actor without a state are
  still written as `null`.
- Existing objects are not modified, as before (`setObjectNotExists`).
- The HTTP access to the device (`node-fetch`, credentials in the URL) is
  unchanged.

One difference: values are written with `ack=true` directly. `createState` used
to write the default value of a newly created state first, without `ack`. For
a new actor state this could reach the device as a switch command with the
state just read from it.

## Build and install

`build/` is not in git, so the adapter has to be built before packing.

```sh
# in this repository, as its owner
npm run build
npm pack --pack-destination ../iobroker.allnetipsocketoutlet4176-builds

# as the ioBroker user
cd /opt/iobroker
./iobroker url /path/to/iobroker.allnetipsocketoutlet4176-builds/iobroker.allnetipsocketoutlet4176-0.0.9.tgz allnetipsocketoutlet4176
./iobroker restart allnetipsocketoutlet4176.0    # and the other instances
```

`iobroker url` installs the package, uploads the admin files and updates the
adapter objects. Instance settings and the objects of the instances are kept.

## Things to know

- ioBroker's `package.json` refers to the package file by path
  (`file:…/iobroker.allnetipsocketoutlet4176-0.0.9.tgz`). Keep that file.
- npm can unpack the package again when it runs in the ioBroker folder, for
  example at ioBroker start when the javascript adapter installs its
  additional npm modules. Changes made directly in
  `node_modules/iobroker.allnetipsocketoutlet4176` are therefore lost: change
  the repository, then build, pack and install.
- Installing `iobroker.allnetipsocketoutlet4176` from npm gives 0.0.8 without
  `io-package.json` until 0.0.9 is published there.

## Checked on 2027-01-01

Environment: js-controller 8.0.2, Node.js 24.24.0, admin 8.3.31,
`@iobroker/adapter-core` 3.6.0.

- Three instances start, read their devices and write all states with
  `ack=true`. No warning, error or deprecation message in the ioBroker log
  or on the console.
- Writing `true` to `triggerForceRefresh` makes the adapter read the device
  again and reset the state.
- Not tested: switching an actor, and the configuration page in admin.

## Not changed, but worth knowing

- From the code, not tested: if a device cannot be reached, reading it fails
  with a rejected promise that nothing catches, in `onReady` and in
  `onTimerTick`. 0.0.8 has the same code there.
- For a device without actors (ALL3419) every timer tick goes through
  `createAllAdapterStatesFromCurrentAllNetObject` and logs one info line.
- `eslint` does not run: `.eslintrc.js` expects a `tsconfig.json`, which the
  repository does not have.
- `build/lib/tools.js` requires `axios`, which is only a dev dependency. The
  adapter does not load that file.
