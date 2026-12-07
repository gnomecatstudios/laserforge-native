/** Machine profiles, persisted in IndexedDB. One profile is active at a time. */
import { defaultMachineProfile, holdToFixedBed, presetSScaleFor } from 'libopenlaser/project';
import type { Id, MachineProfile } from 'libopenlaser/project';
import { deleteProfile, getSetting, listProfiles, saveProfile, setSetting } from '$lib/storage/db';

/** Set once saved profiles have taken their Smoothieware machine's S scale (`presetSScaleFor`). */
const S_SCALE_FIX_KEY = 'profilesSScaleFixed';

class Profiles {
  list = $state.raw<MachineProfile[]>([]);
  activeId = $state<Id | null>(null);
  loaded = $state(false);

  get active(): MachineProfile {
    return this.list.find((p) => p.id === this.activeId) ?? this.list[0] ?? FALLBACK;
  }

  async load(): Promise<void> {
    // Profiles saved by older versions gain fields added since, at their defaults.
    let list = (await listProfiles()).map((p) => defaultMachineProfile({ ...p }));
    // A machine whose case fixes its bed (the OMTech K40+) loses any size past it, such as a
    // controller's stock $130/$131 adopted on connect. The corrected profile is stored.
    list = await Promise.all(
      list.map(async (p) => {
        const held = holdToFixedBed(p);
        if (held !== p) await saveProfile(held);
        return held;
      }),
    );
    // Once: a K40+ profile saved while its preset still had GRBL's S scale (1000) takes
    // Smoothieware's 1, or every grayscale level burns at full power. Only once, so a K40+ fitted
    // with a GRBL board keeps the $30 it reports on connect.
    if (!(await getSetting<boolean>(S_SCALE_FIX_KEY))) {
      list = await Promise.all(
        list.map(async (p) => {
          const maxS = presetSScaleFor(p);
          if (maxS === null) return p;
          const fixed = { ...p, maxS };
          await saveProfile(fixed);
          return fixed;
        }),
      );
      await setSetting(S_SCALE_FIX_KEY, true);
    }
    if (list.length === 0) {
      const profile = defaultMachineProfile();
      await saveProfile(profile);
      list = [profile];
    }
    this.list = list.sort((a, b) => a.name.localeCompare(b.name));
    const stored = await getSetting<Id>('activeProfileId');
    this.activeId = list.some((p) => p.id === stored) ? stored! : list[0].id;
    this.loaded = true;
  }

  async activate(id: Id): Promise<void> {
    this.activeId = id;
    await setSetting('activeProfileId', id);
  }

  async save(change: MachineProfile): Promise<void> {
    const profile = holdToFixedBed(change);
    await saveProfile(profile);
    const others = this.list.filter((p) => p.id !== profile.id);
    this.list = [...others, profile].sort((a, b) => a.name.localeCompare(b.name));
  }

  async remove(id: Id): Promise<void> {
    if (this.list.length <= 1) return;
    await deleteProfile(id);
    this.list = this.list.filter((p) => p.id !== id);
    if (this.activeId === id) await this.activate(this.list[0].id);
  }
}

const FALLBACK = defaultMachineProfile({ id: 'fallback' });

export const profiles = new Profiles();
