/*
 * Created with @iobroker/create-adapter v1.16.0
 */

// The adapter-core module gives you access to the core ioBroker functions
// you need to create an adapter
const utils = require("@iobroker/adapter-core"); // Get common adapter utils

import {
  ALLNETipsocketoutlet4176,
  ALLNETipsocketoutlet4176Actor
} from "./lib/allnetipsocketoutlet4176";

// Load your modules here, e.g.:
// import * as fs from "fs";

// Augment the adapter.config object with the actual types
declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace ioBroker {
    interface AdapterConfig {
      // Define the shape of your options here (recommended)
      allnetdeviceurl: string;
      allnetdeviceusername: string;
      allnetdevicepassword: string;
      syncseconds: number;
      testOnStartup: boolean;
      testOnStartupInvertSwitches: boolean;
      debugVerboseAdapterConnectionInfo: boolean;

      // Or use a catch-all approach
      [key: string]: any;
    }
  }
}

class Allnetipsocketoutlet4176 extends utils.Adapter {
  public constructor(options: Partial<ioBroker.AdapterOptions> = {}) {
    super({
      ...options,
      name: "allnetipsocketoutlet4176"
    });
    this.on("ready", this.onReady.bind(this));
    this.on("objectChange", this.onObjectChange.bind(this));
    this.on("stateChange", this.onStateChange.bind(this));
    // this.on("message", this.onMessage.bind(this));
    this.on("unload", this.onUnload.bind(this));
  }

  /**
   * Is called when databases are connected and adapter received configuration.
   */
  private async onReady(): Promise<void> {
    // Initialize your adapter here

    // The adapters config (in the instance object everything under the attribute "native") is accessible via
    // this.config:
    this.log.info("config allnetdevicehost: " + this.config.allnetdeviceurl);
    this.log.info(
      "config allnetdeviceusername: " + this.config.allnetdeviceusername
    );

    this.log.info("creating ALLNETipsocketoutlet4176 class ...");
    this._allnet = new ALLNETipsocketoutlet4176(
      this.config.allnetdeviceurl,
      this.config.allnetdeviceusername,
      this.config.allnetdevicepassword
    );

    this._allnet.debugOutputXML = this.config.debugVerboseAdapterConnectionInfo;

    if (this._allnet.debugOutputXML) {
      this._allnet.error = this.log.error;
      this._allnet.debug = this.log.debug;
    }

    // If the device cannot be read now, the adapter keeps running and the
    // states are created by the first timer tick that reaches the device.
    if (this.config.testOnStartup && (await this.readDevice())) {
      if (this.config.testOnStartupInvertSwitches) {
        for (var a of this._allnet.actors) {
          if (a.id != null) {
            let switchTo = !a.state;
            await this.switchActor(a.id, switchTo);
          }
        }
      }

      await this.createAllAdapterStatesFromCurrentAllNetObject();
    }

    /*
		For every state in the system there has to be also an object of type state
		Here a simple template for a boolean variable named "testVariable"
		Because every adapter instance uses its own unique namespace variable names can't collide with other adapters variables
		*/
    await this.setObjectAsync("timerIsRunning", {
      type: "state",
      common: {
        name: "timerIsRunning",
        type: "boolean",
        role: "indicator",
        read: true,
        write: false
      },
      native: {}
    });

    // same thing, but the value is flagged "ack"
    // ack should be always set to true if the value is received from or acknowledged from the target system
    await this.setStateAsync("timerIsRunning", { val: false, ack: true });

    await this.ensureChannel("sensors");
    await this.ensureChannel("actors");

    // in this template all states changes inside the adapters namespace are subscribed
    this.subscribeStates("*");

    /*await*/ this.initTimer();
  }

  /**
   * Removes "user:password@" from URLs in a text, so that credentials never
   * reach the log.
   */
  private hideCredentials(text: string): string {
    return text.replace(/(\w+:\/\/)[^\/\s@]*@/g, "$1");
  }

  /**
   * Turns a failure of the device library into a short text for the log.
   * For network errors only the reason is kept, e.g.
   * "connect EHOSTUNREACH 192.168.1.100:80".
   */
  private describeError(err: any): string {
    let text = err instanceof Error ? err.message : String(err);
    const marker = "reason: ";
    const k = text.lastIndexOf(marker);
    if (k >= 0) {
      text = text.substring(k + marker.length);
    }
    return this.hideCredentials(text);
  }

  // null = not read yet, true = last read worked, false = last read failed
  private _deviceReachable: boolean | null = null;

  /**
   * Reads everything from the device. A failure does not end the adapter:
   * it is logged as one warning when the device stops answering (later
   * failures only on debug level) and the next timer tick tries again.
   * @returns true if the device was read
   */
  private async readDevice(): Promise<boolean> {
    if (this._allnet == null) return false;

    const device = this.hideCredentials(String(this.config.allnetdeviceurl));
    try {
      await this._allnet.triggerUpdateAllStates();
    } catch (err) {
      const message =
        "Cannot read the ALLNET device at " +
        device +
        ": " +
        this.describeError(err) +
        ". Trying again every " +
        this.config.syncseconds +
        " seconds.";
      if (this._deviceReachable === false) {
        this.log.debug(message);
      } else {
        this.log.warn(message);
      }
      this._deviceReachable = false;
      return false;
    }

    if (this._deviceReachable === false) {
      this.log.info("The ALLNET device at " + device + " can be read again.");
    }
    this._deviceReachable = true;
    return true;
  }

  /**
   * Switches an actor. A failure does not end the adapter, it is logged as
   * a warning.
   * @returns true if the device confirmed the new state
   */
  private async switchActor(actorID: string, onOff: boolean): Promise<boolean> {
    if (this._allnet == null) return false;

    try {
      await this._allnet.triggerSetActorState(actorID, onOff);
      return true;
    } catch (err) {
      this.log.warn(
        "Cannot switch actor " +
          actorID +
          " of the ALLNET device at " +
          this.hideCredentials(String(this.config.allnetdeviceurl)) +
          " to " +
          onOff +
          ": " +
          this.describeError(err)
      );
      return false;
    }
  }

  private /*async*/ initTimer() {
    if (this._unloaded) return; // no new timer while the adapter shuts down
    if (this._timer == null) {
      this._timer = setTimeout(() => {
        this._timer = null;
        this.onTimerTick();
      }, this.config.syncseconds * 1000);
      /*await*/ this.setStateAsync("timerIsRunning", { val: true, ack: true });
    }
  }

  private destroyTimer() {
    if (this._timer != null) {
      clearTimeout(this._timer);
      this.setStateAsync("timerIsRunning", { val: false, ack: true });
      this._timer = null;
    }
  }

  /**
   * Makes a name usable as part of an object id, the same way the former
   * createState()/createChannel() of js-controller did.
   */
  private toIdPart(name: string): string {
    return name.replace(this.FORBIDDEN_CHARS, "_").replace(/\./g, "_");
  }

  /**
   * Creates the channel object if it does not exist yet.
   * Replaces createChannel(), which js-controller has deprecated.
   */
  private async ensureChannel(channelName: string): Promise<void> {
    await this.setObjectNotExistsAsync(this.toIdPart(channelName), {
      type: "channel",
      common: { name: channelName },
      native: {}
    });
  }

  /**
   * Creates the state object if it does not exist yet and then writes the
   * value read from the device. A value of undefined leaves the state as it
   * is; null is written and marks a state without a reading.
   * Replaces createState(), which js-controller has deprecated.
   */
  private async ensureState(
    channelName: string,
    stateName: string,
    common: ioBroker.StateCommon,
    value?: ioBroker.StateValue
  ): Promise<void> {
    const id =
      (channelName ? this.toIdPart(channelName) + "." : "") +
      this.toIdPart(stateName);

    await this.setObjectNotExistsAsync(id, {
      type: "state",
      common: common,
      native: {}
    });

    if (value !== undefined) {
      await this.setStateAsync(id, { val: value, ack: true });
    }
  }

  private async createAllAdapterStatesFromCurrentAllNetObject() {
    var allnet = this._allnet;
    if (allnet == null || allnet.actors == null || allnet.sensors == null)
      return;

    if (allnet.sensors.length == 0 && allnet.actors.length == 0) return;

    let adapterPrefix = this.name + "." + this.instance;
    this.log.info(
      "createAllAdapterStatesFromCurrentAllNetObject for ALLNETadapter=" +
        adapterPrefix
    );

    await this.ensureState(
      "",
      "device_name",
      {
        name: "device_name",
        def: "",
        type: "string",
        read: true,
        write: false,
        role: "value",
        desc: "Device name"
      },
      allnet.device_name
    );

    await this.ensureState(
      "",
      "device_date",
      {
        name: "device_date",
        def: "",
        type: "string",
        read: true,
        write: false,
        role: "value",
        desc: "Device name"
      },
      allnet.device_date
    );

    await this.ensureState(
      "",
      "device_uptime",
      {
        name: "device_uptime",
        def: "",
        type: "string",
        read: true,
        write: false,
        role: "value",
        desc: "Device Uptime"
      },
      allnet.device_uptime
    );

    await this.ensureState(
      "",
      "firmware",
      {
        name: "firmware",
        def: "",
        type: "string",
        read: true,
        write: false,
        role: "value",
        desc: "Device Firwmare"
      },
      allnet.firmware
    );

    await this.ensureState(
      "",
      "hardware_model",
      {
        name: "hardware_model",
        def: "",
        type: "string",
        read: true,
        write: false,
        role: "value",
        desc: "Device Hardware Model"
      },
      allnet.hardware_model
    );

    await this.ensureState(
      "",
      "hardware_revision",
      {
        name: "hardware_revision",
        def: "",
        type: "string",
        read: true,
        write: false,
        role: "value",
        desc: "Device Hardware Revision"
      },
      allnet.hardware_revision
    );

    // no value is written here: reading from the device is triggered by
    // writing to this state, see onStateChange()
    await this.ensureState("", "triggerForceRefresh", {
      name: "triggerForceRefresh",
      type: "boolean",
      read: false,
      write: true,
      role: "switch",
      desc: "Trigger reading data from device and update states"
    });

    for (var aiter of allnet.actors) {
      let a = aiter; // make copy against function capturing "closure" issue in for loops
      if (a.id == null || a.id.length == 0) continue;

      await this.ensureState(
        "actors",
        "actor_" + a.id + "_id",
        {
          name: "actor_" + a.id + "_id",
          def: a.id ? a.id : "",
          type: "string",
          read: true,
          write: false,
          role: "value",
          desc: "Actor id"
        },
        a.id
      );

      await this.ensureState(
        "actors",
        "actor_" + a.id + "_name",
        {
          name: "actor_" + a.id + "_name",
          def: a.name ? a.name : "",
          type: "string",
          read: true,
          write: false,
          role: "value",
          desc: "Actor name"
        },
        a.name ? a.name : undefined
      );

      await this.ensureState(
        "actors",
        "actor_" + a.id + "_state",
        {
          name: "actor_" + a.id + "_state",
          def: a.state,
          type: "boolean",
          read: true,
          write: true,
          role: "switch",
          desc: "Actor current switch status"
        },
        a.state !== undefined ? a.state : null
      );
    }

    for (var siter of allnet.sensors) {
      let s = siter; // make copy against function capturing "closure" issue in for loops
      if (s.id == null || s.id.length == 0) continue;

      // a sensor without a numeric reading is written as null and gets no default
      const current = Number(s.current);
      const hasReading = Number.isFinite(current);

      await this.ensureState(
        "sensors",
        "sensor_" + s.id + "_id",
        {
          name: "sensor_" + s.id + "_id",
          def: s.id ? s.id : "",
          type: "string",
          read: true,
          write: false,
          role: "value",
          desc: "Sensor id"
        },
        s.id
      );

      await this.ensureState(
        "sensors",
        "sensor_" + s.id + "_name",
        {
          name: "sensor_" + s.id + "_name",
          def: s.name ? s.name : "",
          type: "string",
          read: true,
          write: false,
          role: "value",
          desc: "Sensor name"
        },
        s.name ? s.name : undefined
      );

      await this.ensureState(
        "sensors",
        "sensor_" + s.id + "_value",
        {
          name: "sensor_" + s.id + "_value",
          def: hasReading ? current : undefined,
          type: "number",
          read: true,
          write: false,
          role: "value",
          desc: "Sensor Current Value"
        },
        hasReading ? current : null
      );

      await this.ensureState(
        "sensors",
        "sensor_" + s.id + "_unit",
        {
          name: "sensor_" + s.id + "_unit",
          def: s.unit,
          type: "string",
          read: true,
          write: false,
          role: "value",
          desc: "Sensor Unit of Value"
        },
        s.unit !== undefined ? s.unit : null
      );
    }

    var athis = this; // capture
    allnet.onActorUpdated = (obj: any) => {
      if (this._inOnTimerTick > 0) return; // refresh will follow up in onTimerTick code itself
      athis.refreshAllAdapterStatesFromCurrentAllNetObject();
    };
    allnet.onSensorUpdated = (obj: any) => {
      if (this._inOnTimerTick > 0) return; // refresh will follow up in onTimerTick code itself
      athis.refreshAllAdapterStatesFromCurrentAllNetObject();
    };
    this._statesCreated = true;
    return;
  }

  // false until the states have been created from a successful read, which
  // can be later than the start if the device could not be reached then
  private _statesCreated: boolean = false;

  private async refreshAllAdapterStatesFromCurrentAllNetObject() {
    var allnet = this._allnet;
    if (allnet == null || allnet.actors == null || allnet.actors.length == 0)
      return;

    let adapterPrefix = this.name + "." + this.instance;
    this.log.debug(
      "refreshAllAdapterStatesFromCurrentAllNetObject for ALLNETadapter=" +
        adapterPrefix
    );

    if (allnet != null && allnet.device_date != null) {
      this.setStateAsync(adapterPrefix + ".device_date", {
        val: allnet.device_date,
        ack: true
      });
    }

    if (allnet != null && allnet.device_uptime != null) {
      this.setStateAsync(adapterPrefix + ".device_uptime", {
        val: allnet.device_uptime,
        ack: true
      });
    }

    for (var aiter of allnet.actors) {
      let a = aiter; // make copy against function capturing "closure" issue in for loops
      if (a.id == null || a.id.length == 0) continue;

      this.setStateAsync(adapterPrefix + ".actors.actor_" + a.id + "_state", {
        val: a.state,
        ack: true
      });
    }

    for (var siter of allnet.sensors) {
      let s = siter; // make copy against function capturing "closure" issue in for loops
      if (s.id == null || s.id.length == 0) continue;

      this.setStateAsync(adapterPrefix + ".sensors.sensor_" + s.id + "_value", {
        val: Number(s.current),
        ack: true
      });
    }
  }

  private _inOnTimerTick: number = 0;
  private async onTimerTick() {
    if (this._allnet == null) return;
    var now = Date.now();

    if (this._inOnTimerTick > 0) {
      this.log.debug("onTimerTick reentrant ignored  now=" + now);
      return;
    } else {
      this.log.debug("onTimerTick started...  now=" + now);
    }
    this._inOnTimerTick++;
    try {
      if (await this.readDevice()) {
        if (!this._statesCreated || this._allnet.actors.length <= 0) {
          await this.createAllAdapterStatesFromCurrentAllNetObject();
        } else {
          await this.refreshAllAdapterStatesFromCurrentAllNetObject();
        }
      }
      // also after a failed read, so that the next tick tries again
      await this.initTimer();
    } finally {
      this.log.debug("onTimerTick finished.  now=" + now);
      this._inOnTimerTick--;
    }
  }

  private _timer: NodeJS.Timeout | null = null;
  private _allnet: ALLNETipsocketoutlet4176 | null = null;
  private _unloaded: boolean = false;

  /**
   * Is called when adapter shuts down - callback has to be called under any circumstances!
   */
  private onUnload(callback: () => void): void {
    try {
      this._unloaded = true;
      this.destroyTimer();
      this.log.debug("cleaned everything up...");
      callback();
    } catch (e) {
      callback();
    }
  }

  /**
   * Is called if a subscribed object changes
   */
  private onObjectChange(
    id: string,
    obj: ioBroker.Object | null | undefined
  ): void {
    if (obj) {
      // The object was changed
      this.log.debug(`object ${id} changed: ${JSON.stringify(obj)}`);
    } else {
      // The object was deleted
      this.log.debug(`object ${id} deleted`);
    }
  }

  private _triggerForceRefreshRunning = 0;

  /**
   * Is called if a subscribed state changes
   */
  private onStateChange(
    id: string,
    state: ioBroker.State | null | undefined
  ): void {
    let allnet = this._allnet;
    if (allnet == null || allnet.actors == null || allnet.actors.length == 0)
      return;

    if (state) {
      // The state was changed
      this.log.debug(`state ${id} changed: ${state.val} (ack = ${state.ack})`);
      let adapterPrefix = this.name + "." + this.instance;

      if (id != null && id == adapterPrefix + ".triggerForceRefresh") {
        if (!state.ack && state.val) {
          this.log.debug(
            "triggerUpdateAllStates triggered by triggerForceRefresh state change..."
          );
          this._triggerForceRefreshRunning++;
          if (this._triggerForceRefreshRunning == 1)
            setTimeout(async () => {
              if (allnet == null) return;
              if (this._inOnTimerTick <= 0) {
                this._inOnTimerTick++;

                try {
                  let hadTimer = this._timer != null;

                  if (hadTimer) this.destroyTimer();
                  this.log.debug(
                    "triggerUpdateAllStates triggered by triggerForceRefresh state change now awaiting..."
                  );
                  if (await this.readDevice()) {
                    await this.refreshAllAdapterStatesFromCurrentAllNetObject();
                  }

                  if (hadTimer) {
                    this.initTimer(); // restart timer to avoid immediate updata gain
                  }
                  this.log.debug(
                    "triggerUpdateAllStates triggered by triggerForceRefresh state change awaiting done..."
                  );
                  this.setState(adapterPrefix + ".triggerForceRefresh", {
                    val: false,
                    ack: true
                  });
                } finally {
                  this._inOnTimerTick--;
                  this._triggerForceRefreshRunning = 0;
                }
              } else {
                this.log.debug(
                  "triggerUpdateAllStates ignored due to timer update running ..."
                );
                this.setState(adapterPrefix + ".triggerForceRefresh", {
                  val: false,
                  ack: true
                });
              }
              this._triggerForceRefreshRunning = 0;
            }, 500 /*rather soon */);
        }
        return;
      }

      let stateprefix = ".actors.actor_";
      let statepostfix = "_state";
      if (
        id != null &&
        id.endsWith(statepostfix) &&
        !state.ack &&
        state.val != undefined
      ) {
        let k = id.indexOf(stateprefix);
        if (k >= 0) {
          let actorID = id.substring(
            k + stateprefix.length,
            id.length - statepostfix.length
          );

          let newVal: boolean;

          if (
            state.val === "0" ||
            state.val === 0 ||
            state.val === false ||
            state.val === "false"
          )
            newVal = false;
          else if (
            state.val === "1" ||
            state.val === 1 ||
            state.val === true ||
            state.val === "true"
          )
            newVal = true;
          else {
            this.log.error(
              "Discarding invalid state value for ActorID=" +
                actorID +
                " to change state to " +
                state.val
            );
            return;
          }

          var a = allnet.actors.find(x => x.id == actorID);
          if (a != null) {
            this.log.debug(
              "Sending State Change for ActorID=" +
                actorID +
                " to change state to " +
                newVal +
                " ..."
            );
            this.switchActor(actorID, newVal); // logs a warning if it fails
          } else {
            this.log.error(
              "Discarding unknown State Change for ActorID=" +
                actorID +
                " to change state to " +
                newVal
            );
          }
        }
      }
    } else {
      // The state was deleted
      this.log.debug(`state ${id} deleted`);
    }
  }

  // /**
  //  * Some message was sent to this instance over message box. Used by email, pushover, text2speech, ...
  //  * Using this method requires "common.message" property to be set to true in io-package.json
  //  */
  // private onMessage(obj: ioBroker.Message): void {
  // 	if (typeof obj === "object" && obj.message) {
  // 		if (obj.command === "send") {
  // 			// e.g. send email or pushover or whatever
  // 			this.log.info("send command");

  // 			// Send response in callback if required
  // 			if (obj.callback) this.sendTo(obj.from, obj.command, "Message received", obj.callback);
  // 		}
  // 	}
  // }
}

if (require.main !== module) {
  // Export the constructor in compact mode
  module.exports = (options: Partial<ioBroker.AdapterOptions> | undefined) =>
    new Allnetipsocketoutlet4176(options);
} else {
  // otherwise start the instance directly
  (() => new Allnetipsocketoutlet4176())();
}
