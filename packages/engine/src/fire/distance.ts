// Distance attenuation, air absorption and direct-to-reverberant balance.
import { exp2, LN2, pow } from "../dsp/math";
import type { FireDrive } from "./drive";
import {
  DISTANCE_CUTOFF,
  DISTANCE_OUTDOOR_LOSS,
  DISTANCE_REFERENCE_METRES,
  DISTANCE_ROLLOFF,
  DISTANCE_ROOM_LOSS,
  EVENT_FLOOR,
  OUTDOOR_CUTOFF,
  OUTDOOR_SEND,
  SECOND_POLE_METRES,
  SEND_FAR_DB,
  SEND_FAR_METRES,
  SEND_NEAR_DB,
  SEND_NEAR_METRES,
} from "./trims";

const nearSend = 10 ** (SEND_NEAR_DB / 20);
const sendExponent =
  (SEND_FAR_DB - SEND_NEAR_DB) /
  (20 * Math.log10(SEND_FAR_METRES / SEND_NEAR_METRES));

export class Distance {
  gain = 1;
  send = 0;
  private pole = 0;
  private second = false;
  private readonly firstState = new Float64Array(2);
  private readonly secondState = new Float64Array(2);
  configure(drive: FireDrive) {
    const d = drive.d;
    const outdoors = drive.p.room.kind === "outdoors";
    const far = Math.max(1, d.distance / SECOND_POLE_METRES);
    d.lowpassHz =
      ((DISTANCE_CUTOFF / (1 + DISTANCE_ROLLOFF * d.distance)) *
        (outdoors ? OUTDOOR_CUTOFF : 1)) /
      far;
    this.pole = 1 - exp2((-2 * Math.PI * d.lowpassHz) / (LN2 * drive.rate));
    this.second = d.distance > SECOND_POLE_METRES;
    this.gain = exp2(d.distanceDb / 6.020599913279624);
    // Compensate for increasing reflected energy beyond the reference distance.
    const spread = Math.max(0, d.distance / DISTANCE_REFERENCE_METRES - 1);
    const scattering = outdoors ? DISTANCE_OUTDOOR_LOSS : DISTANCE_ROOM_LOSS;
    const loss = Math.sqrt(1 + scattering * spread * spread);
    this.gain = Math.max(0.1, this.gain / loss);
    d.eventFloor = EVENT_FLOOR / this.gain;
    this.send =
      nearSend *
      pow(
        Math.max(SEND_NEAR_METRES, Math.min(SEND_FAR_METRES, d.distance)) /
          SEND_NEAR_METRES,
        sendExponent,
      ) *
      (outdoors ? OUTDOOR_SEND : 1);
  }
  filter(channel: number, input: number) {
    const first =
      this.firstState[channel] +
      this.pole * (input - this.firstState[channel]) +
      1e-20 -
      1e-20;
    this.firstState[channel] = first;
    if (!this.second) {
      this.secondState[channel] = first;
      return first;
    }
    const second =
      this.secondState[channel] +
      this.pole * (first - this.secondState[channel]) +
      1e-20 -
      1e-20;
    this.secondState[channel] = second;
    return second;
  }
  reset() {
    this.firstState.fill(0);
    this.secondState.fill(0);
  }
}
