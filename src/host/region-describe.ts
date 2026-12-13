// "Noodlr: describe on entry", a Region Behavior. The Gamemaster adds it to a region and writes a
// note about the place; when a player's character moves into the region while the hosted bot minds
// the table, the bot narrates what the character perceives from that note. With a human GM online,
// or without the hosted bot, it does nothing.
//
// Declared in module.json (`documentTypes.RegionBehavior.describe`), so its type is
// "noodlr.describe". Foundry runs a region's behaviours on every client, so the handler can rely on
// running inside the bot's browser too; `offerTableEvent` is what limits it to the bot in charge.

import { warn } from "../constants";
import { sceneTitle } from "../tipster/scene";
import { offerTableEvent } from "./autopilot";

export const DESCRIBE_TYPE = "noodlr.describe";
const NOTE_MAX = 2_000;

/** Register the behaviour type. Call at `init`, before Foundry localises data models. */
export function registerDescribeBehavior(): void {
  const f = (globalThis as any).foundry;
  const Base = f?.data?.regionBehaviors?.RegionBehaviorType;
  const fields = f?.data?.fields;
  const EVENTS = (globalThis as any).CONST?.REGION_EVENTS;
  if (!Base || !fields || !EVENTS?.TOKEN_MOVE_IN) {
    warn("the 'describe on entry' region behaviour is unavailable in this Foundry version");
    return;
  }

  const StringField: new (options?: Record<string, unknown>) => any = fields.StringField;

  /** A note is several lines of prose: show it as a text box in the behaviour sheet. */
  class NoteField extends StringField {
    _toInput(config: any) {
      config.elementType ??= "textarea";
      return super._toInput(config);
    }
  }

  async function onMoveIn(this: any, event: any): Promise<void> {
    const token = event?.data?.token;
    const user = event?.user;
    if (!token || !user || token.hidden || !token.actor?.hasPlayerOwner) return;
    const scene = this.scene ?? token.parent;
    const accepted = offerTableEvent(
      {
        kind: "region",
        userId: String(user.id),
        userName: String(user.name ?? "A player"),
        token: String(token.name ?? "Someone"),
        regionId: String(this.region?.id ?? ""),
        regionName: String(this.region?.name ?? "a place"),
        sceneName: sceneTitle(scene, false) || "this scene",
        note: String(this.note ?? "").slice(0, NOTE_MAX),
      },
      [token],
    );
    if (accepted && this.once) await this.behavior?.update?.({ disabled: true });
  }

  class DescribeOnEntry extends Base {
    static LOCALIZATION_PREFIXES = ["NOODLR.Behavior.Describe"];

    static defineSchema() {
      return {
        note: new NoteField({ required: true, blank: true, initial: "" }),
        once: new fields.BooleanField({ initial: false }),
      };
    }

    static events = { [EVENTS.TOKEN_MOVE_IN]: onMoveIn };
  }

  const cfg = (globalThis as any).CONFIG?.RegionBehavior;
  if (!cfg) return;
  cfg.dataModels[DESCRIBE_TYPE] = DescribeOnEntry;
  cfg.typeIcons[DESCRIBE_TYPE] = "fa-solid fa-feather-pointed";
  cfg.typeLabels[DESCRIBE_TYPE] = "NOODLR.Behavior.Describe.Label";
}
