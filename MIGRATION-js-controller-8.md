# Migration to js-controller 8 / Node.js 24 (versions 0.0.9 and 0.0.10)

Branch `mghomedevMigrationJsController8`, created on 2027-01-01 from `master`
(commit `5bab854`, version 0.0.8).

## Summary

The adapter code of 0.0.8 still ran on js-controller 8, but it could not be
installed from npm and it filled the log with deprecation messages. Version
0.0.9 fixes both. Object ids, object definitions and the values written to the
states are unchanged.

Version 0.0.10 keeps the adapter running when a device cannot be reached and
keeps the device password out of the log.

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

## What changed in 0.0.9

| Area | Change | Reason |
|---|---|---|
| `package.json` `files` | added `admin/` and `io-package.json` | the package must contain them to be installable |
| `src/main.ts` | `createState`/`createChannel` replaced by the helpers `ensureState`/`ensureChannel`, built on `setObjectNotExistsAsync` and `setStateAsync` | js-controller 8 logs `Method "createState" is deprecated` for every call |
| `src/main.ts` | `module.parent` replaced by `require.main !== module` | `module.parent` is deprecated in Node.js |
| `src/main.ts`, `src/lib/allnetipsocketoutlet4176.ts` | `substr` replaced by `substring`; unused imports of `punycode` and `util.isNullOrUndefined` removed | deprecated in JavaScript / Node.js |
| `io-package.json` | same version as `package.json` (it still said 0.0.2), news entry | ioBroker showed 0.0.2 as the adapter version |
| `package.json`, `README.md` | new version, changelog, install instructions | new release |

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

One difference: values are written with `ack=true` directly. `createState` used
to write the default value of a newly created state first, without `ack`. For
a new actor state this could reach the device as a switch command with the
state just read from it.

## What changed in 0.0.10

### The problem

Up to 0.0.9 a failed request to the device ended in a rejected promise that
nothing caught: at start, at every poll, on a switch command and on a forced
refresh. js-controller 8 then does this:

1. The adapter logs `unhandled promise rejection: undefined` and exits with
   code 6. The reason is missing because the library rejects with a string.
2. The controller starts the instance again after 30 seconds.
3. After the third crash it logs `Do not restart adapter ... because restart
   loop detected` and leaves the instance stopped until it is started by hand.

A device that was off for more than a minute or two therefore left its instance
stopped for good. In addition, every failure message quoted the request URL,
which contained user name and password. With "verbose connection info"
switched on, these messages go to the ioBroker log.

### The changes

| Area | Change |
|---|---|
| `readDevice()` in `src/main.ts` | Every read of the device goes through it. A failure is logged as one warning when the device stops answering, later failures only on debug level, and one info line when the device answers again. The adapter keeps running and the timer keeps polling. |
| `switchActor()` in `src/main.ts` | A switch command that fails is logged as a warning. |
| `_statesCreated` in `src/main.ts` | If the device could not be reached at start, the states are created by the first poll that reaches it. |
| `onUnload` in `src/main.ts` | No new timer is started while the adapter shuts down. |
| `requestXMLGetFromSimpleHTTP()` in the library | The login is sent in the `Authorization` header and is no longer put into the URL. The device receives the same header as before. A password with special characters, which made the old URL invalid, works now. |
| `requestXMLGetFromSimpleHTTP()` in the library | A request is given up after 30 seconds, so a device that accepts the connection but does not answer cannot stop the polling. |

The warning looks like this:

```
Cannot read the ALLNET device at http://192.168.1.100:80/xml/: connect ECONNREFUSED 192.168.1.100:80. Trying again every 500 seconds.
```

### Things to know about the new behaviour

- The next attempt comes with the next poll, that is after `syncseconds`.
  Before, ioBroker restarted the instance after 30 seconds, up to twice.
- While a device cannot be reached, its states keep their last values.
- After a failed switch command the state keeps the requested value without
  `ack`. For a device with actors, the next successful poll writes the real
  state again.
- Errors that do not come from the device, for example from the ioBroker
  database, are not caught and still end the adapter.

## Build and install

`build/` is not in git, so the adapter has to be built before packing.

```sh
# in this repository, as its owner
npm run build
npm pack --pack-destination ../iobroker.allnetipsocketoutlet4176-builds

# as the ioBroker user
cd /opt/iobroker
./iobroker url /path/to/iobroker.allnetipsocketoutlet4176-builds/iobroker.allnetipsocketoutlet4176-0.0.10.tgz allnetipsocketoutlet4176
./iobroker restart allnetipsocketoutlet4176.0    # and the other instances
```

`iobroker url` installs the package, uploads the admin files and updates the
adapter objects. Instance settings and the objects of the instances are kept.

## Things to know about the installation

- ioBroker's `package.json` refers to the package file by path
  (`file:…/iobroker.allnetipsocketoutlet4176-0.0.10.tgz`). Keep that file.
- npm can unpack the package again when it runs in the ioBroker folder, for
  example at ioBroker start when the javascript adapter installs its
  additional npm modules. Changes made directly in
  `node_modules/iobroker.allnetipsocketoutlet4176` are therefore lost: change
  the repository, then build, pack and install.
- Installing `iobroker.allnetipsocketoutlet4176` from npm gives 0.0.8 without
  `io-package.json` until a newer version is published there.

## Checked on 2027-01-01

Environment: js-controller 8.0.2, Node.js 24.24.0, admin 8.3.31,
`@iobroker/adapter-core` 3.6.0.

Version 0.0.9:

- Three instances start, read their devices and write all states with
  `ack=true`. No warning, error or deprecation message in the ioBroker log
  or on the console. The same holds after a full restart of ioBroker.
- Writing `true` to `triggerForceRefresh` makes the adapter read the device
  again and reset the state.
- Actors were switched through ioBroker and the devices confirmed the new
  states.

Version 0.0.10:

- The three instances start and write the same states as before.
- The three devices were read with the new login header. For each stored login
  the header is identical to the one the old URL form produced, and each
  device rejects a wrong password.
- With the access to one device blocked, its instance logged the one warning
  at start, did not end and kept its timer running. At the next poll after
  the block was removed it logged that the device can be read again and
  wrote the states.
- An instance whose device is switched off logged the warning three seconds
  after its start (`connect EHOSTUNREACH`) and kept running.
- The same sequence, a failed switch command and a failed forced refresh were
  also run against a simulated device, with no unhandled rejection.
- With a failed read, neither the rejection nor the messages of the library
  contain the password.
- `npm run test:package` passes.
- Not tested: the configuration page in admin.

## Not changed, but worth knowing

- For a device without actors (ALL3419) every timer tick goes through
  `createAllAdapterStatesFromCurrentAllNetObject` and logs one info line.
- `eslint` does not run: `.eslintrc.js` expects a `tsconfig.json`, which the
  repository does not have.
- `build/lib/tools.js` requires `axios`, which is only a dev dependency. The
  adapter does not load that file.
