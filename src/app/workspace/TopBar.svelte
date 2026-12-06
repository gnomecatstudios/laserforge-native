<script lang="ts">
  import { convertSelectedText } from '../text-actions';
  import { checkForUpdates } from '../updates/updates.svelte';
  import { DropdownMenu } from 'bits-ui';
  import FolderOpen from '@lucide/svelte/icons/folder-open';
  import Save from '@lucide/svelte/icons/save';
  import Undo2 from '@lucide/svelte/icons/undo-2';
  import Redo2 from '@lucide/svelte/icons/redo-2';
  import Menu from '@lucide/svelte/icons/menu';
  import CircleHelp from '@lucide/svelte/icons/circle-help';
  import FileCode from '@lucide/svelte/icons/file-code';
  import { openPhoneCapture } from '../phone/phone-capture.svelte';
  import { openMaterialTest } from '../state/material-test.svelte';
  import { openShadowBox } from '../shadowbox/actions.svelte';
  import Logo from '$lib/ui/Logo.svelte';
  import { formatCombo } from '../lib/keys';
  import { DRAWING_KEYS, UPDATE_KEYS } from '../shortcuts';
  import { editor } from '../state/editor.svelte';
  import { canRedoPicks, canUndoPicks, redoPicks, undoPicks } from './separation.svelte';
  import { activeAdapter, connectedAdapter, DEFAULT_ADAPTER } from '../machines/registry';
  import { session } from '../state/session.svelte';
  import { route } from '../state/route.svelte';
  import { ui } from '../state/ui.svelte';
  import * as actions from '../actions';
  import ConnectButton from '../connect/ConnectButton.svelte';
  import MachineMenu from '../machine/MachineMenu.svelte';

  const saveState = $derived(
    editor.gcode
      ? 'G-code file'
      : session.autosave === 'error'
        ? 'Autosave failed'
        : editor.dirty
          ? editor.fileName
            ? 'Unsaved changes'
            : session.autosave === 'pending'
              ? 'Saving…'
              : 'Saved in browser'
          : 'Saved',
  );

  let editingName = $state(false);
  /** An open G-code file exports as G-code, whatever the machine. */
  const exportLabel = $derived(editor.gcode ? 'Export G-code' : activeAdapter().exportLabel);
  /** The selected machine's first way in; G-code files go to the G-code machine. */
  const live = $derived((editor.gcode ? DEFAULT_ADAPTER : activeAdapter()).live);

  function rename(event: Event) {
    const value = (event.currentTarget as HTMLInputElement).value.trim();
    editingName = false;
    if (value && editor.project && value !== editor.project.name) {
      editor.commit((p) => ({ ...p, name: value }));
    }
  }

  type MenuItem = {
    label: string;
    keys?: string;
    run: () => void;
    projectOnly?: boolean;
    documentOnly?: boolean;
    testid?: string;
  };
  const menu: Array<MenuItem | 'separator'> = $derived([
    { label: 'New project', keys: 'Mod+N', run: () => actions.newProject() },
    { label: 'Open project or G-code…', keys: 'Mod+O', run: () => actions.openFile() },
    { label: 'Save as…', keys: 'Mod+Shift+S', run: () => actions.saveProjectAs(), projectOnly: true },
    { label: 'Close project', run: () => actions.closeDocument(), documentOnly: true },
    'separator',
    { label: 'Import image or SVG…', keys: 'Mod+I', run: () => void actions.importArt() },
    {
      label: 'Import a drawing (ink only mode)…',
      keys: DRAWING_KEYS,
      run: () => void actions.importDrawing(),
    },
    { label: 'Scan art with phone…', run: () => void openPhoneCapture() },
    {
      label: 'Split photo for a shadow box…',
      run: () => openShadowBox(),
      projectOnly: true,
      testid: 'menu-shadowbox',
    },
    { label: 'Convert selected text to paths', run: convertSelectedText, projectOnly: true },
    {
      label: 'Material test grid…',
      run: openMaterialTest,
      projectOnly: true,
      testid: 'menu-material-test',
    },
    'separator',
    {
      label: `${exportLabel}…`,
      keys: 'Mod+E',
      run: () => void actions.exportJob(),
      documentOnly: true,
      testid: 'menu-export',
    },
    { label: 'Print template…', keys: 'Mod+P', run: () => actions.printDesign(), projectOnly: true },
    'separator',
    { label: 'Machine profiles', run: () => (ui.profilesOpen = true) },
    { label: 'Device settings ($$)', run: () => (ui.deviceSettingsOpen = true) },
    { label: 'Preferences', run: () => (ui.preferencesOpen = true) },
    { label: 'Keyboard shortcuts', keys: '?', run: () => (ui.shortcutsOpen = true) },
    'separator',
    { label: 'Take the tour', run: () => (ui.tourOpen = true) },
    { label: 'Check for updates', keys: UPDATE_KEYS, run: () => void checkForUpdates() },
    { label: 'About', run: () => route.go('about') },
  ]);
</script>

<header class="topbar">
  <button
    type="button"
    class="home"
    onclick={() => actions.closeDocument()}
    aria-label="Back to start"
    title="Back to start"
  >
    <Logo size={28} wordmark={false} />
  </button>
  <DropdownMenu.Root>
    <DropdownMenu.Trigger class="menu-trigger" aria-label="Menu" data-testid="app-menu">
      <Menu size={18} /><span>Menu</span>
    </DropdownMenu.Trigger>
    <DropdownMenu.Portal>
      <DropdownMenu.Content class="ol-menu" sideOffset={6} align="start">
        {#each menu as item, i (i)}
          {#if item === 'separator'}
            <DropdownMenu.Separator class="ol-menu-sep" />
          {:else}
            <DropdownMenu.Item
              class="ol-menu-item"
              disabled={(item.projectOnly && !editor.project) ||
                (item.documentOnly && !editor.project && !editor.gcode)}
              onSelect={item.run}
            >
              <span data-testid={item.testid}>{item.label}</span>
              {#if item.keys}<span class="ol-menu-keys mono">{formatCombo(item.keys)}</span>{/if}
            </DropdownMenu.Item>
          {/if}
        {/each}
      </DropdownMenu.Content>
    </DropdownMenu.Portal>
  </DropdownMenu.Root>
  <div class="divider-v"></div>

  <div class="doc">
    {#if editor.project}
      {#if editingName}
        <!-- svelte-ignore a11y_autofocus -->
        <input
          class="name-input"
          value={editor.project.name}
          aria-label="Project name"
          autofocus
          onblur={rename}
          onkeydown={(e) => {
            if (e.key === 'Enter') (e.currentTarget as HTMLInputElement).blur();
            if (e.key === 'Escape') editingName = false;
          }}
        />
      {:else}
        <button
          type="button"
          class="name"
          onclick={() => (editingName = true)}
          title="Rename project"
          data-testid="project-name"
        >
          {editor.project.name}
        </button>
      {/if}
    {:else if editor.gcode}
      <FileCode size={16} />
      <span class="name static">{editor.gcode.name}</span>
    {/if}
    <span class="save-state" class:warn={session.autosave === 'error'}>{saveState}</span>
  </div>

  <div class="group">
    <button
      type="button"
      class="icon-btn"
      aria-label="Open project or G-code"
      title="Open project or G-code ({formatCombo('Mod+O')})"
      onclick={() => actions.openFile()}
    >
      <FolderOpen size={18} />
    </button>
    <button
      type="button"
      class="icon-btn"
      aria-label="Save project"
      title="Save project ({formatCombo('Mod+S')})"
      disabled={!editor.project}
      onclick={() => actions.saveProject()}
      data-testid="save-project"
    >
      <Save size={18} />
    </button>
    <div class="divider-v gap"></div>
    <button
      type="button"
      class="icon-btn"
      aria-label="Undo"
      title="Undo ({formatCombo('Mod+Z')})"
      disabled={!editor.canUndo && !canUndoPicks()}
      onclick={() => undoPicks() || editor.undo()}
    >
      <Undo2 size={18} />
    </button>
    <button
      type="button"
      class="icon-btn"
      aria-label="Redo"
      title="Redo ({formatCombo('Mod+Shift+Z')})"
      disabled={!editor.canRedo && !canRedoPicks()}
      onclick={() => redoPicks() || editor.redo()}
    >
      <Redo2 size={18} />
    </button>
  </div>
  <div class="divider-v"></div>
  <MachineMenu />

  <div class="spacer"></div>

  <div class="segmented view" role="group" aria-label="View">
    <button
      type="button"
      aria-pressed={editor.view === 'design'}
      disabled={!editor.project}
      onclick={() => (editor.view = 'design')}
      data-testid="view-design"
    >
      Design
    </button>
    <button
      type="button"
      aria-pressed={editor.view === 'bitmap'}
      disabled={!editor.project}
      title="Photo and raster prep for images"
      onclick={() => (editor.view = 'bitmap')}
      data-testid="view-bitmap"
    >
      Bitmap
    </button>
    <button
      type="button"
      aria-pressed={editor.view === 'depth'}
      disabled={!editor.project}
      title="Depth maps for 3D relief engraving"
      onclick={() => (editor.view = 'depth')}
      data-testid="view-depth"
    >
      Depth
    </button>
    {#if editor.view === 'shadowbox' || editor.project?.shadowBox}
      <button
        type="button"
        aria-pressed={editor.view === 'shadowbox'}
        disabled={!editor.project}
        title="Split a photo into layers for a shadow box"
        onclick={() => openShadowBox()}
        data-testid="view-shadowbox"
        class="nowrap"
      >
        Shadow Box
      </button>
    {/if}
    <button
      type="button"
      aria-pressed={editor.view === 'preview'}
      onclick={() => (editor.view = 'preview')}
      data-testid="view-preview">Preview</button
    >
  </div>
  {#if live && !connectedAdapter()}
    <ConnectButton size="small" testid="topbar-connect" />
  {/if}
  <button type="button" class="icon-btn" aria-label="Help" title="Help" onclick={() => route.go('help')}>
    <CircleHelp size={18} />
  </button>
</header>

<style>
  .nowrap {
    white-space: nowrap;
  }

  .topbar {
    height: var(--ol-topbar-h);
    flex-shrink: 0;
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 0 12px 0 14px;
    border-bottom: 1px solid var(--ol-border);
    background: var(--ol-surface);
    min-width: 0;
  }

  .home {
    display: flex;
    border: 0;
    background: none;
    padding: 2px;
    border-radius: var(--ol-radius-md);
    color: var(--ol-text);
  }

  :global(.menu-trigger) {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 32px;
    margin-left: -4px;
    padding: 0 10px 0 8px;
    border-radius: var(--ol-radius-md);
    border: 1px solid var(--ol-border);
    background: var(--ol-surface-2);
    color: var(--ol-text);
    font-weight: 500;
  }

  :global(.menu-trigger:hover),
  :global(.menu-trigger[data-state='open']) {
    border-color: var(--ol-border-strong);
  }

  .doc {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    flex-shrink: 0;
  }

  .name {
    border: 0;
    background: none;
    padding: 4px 6px;
    margin-left: -6px;
    border-radius: 6px;
    font-weight: 500;
    max-width: 220px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .name:hover:not(.static) {
    background: var(--ol-surface-2);
  }

  .name-input {
    height: 30px;
    width: 200px;
    padding: 0 8px;
    border-radius: 6px;
    border: 1px solid var(--ol-beam);
    background: var(--ol-bg);
    font-weight: 500;
  }

  .save-state {
    font-size: var(--ol-fs-sm);
    color: var(--ol-text-muted);
    white-space: nowrap;
  }

  .save-state.warn {
    color: var(--ol-hold);
  }

  .group {
    display: flex;
    align-items: center;
    gap: 2px;
    margin-left: 4px;
  }

  .divider-v.gap {
    margin: 0 6px;
  }

  .spacer {
    flex-grow: 1;
  }

  .view button {
    font-size: var(--ol-fs-md);
    padding: 0 14px;
  }

  /* Narrow windows (down to the Raspberry Pi 7" touchscreen): tighter spacing, and the
     autosave note shows only when it warns. Matches the machine pill's compact step. */
  @media (max-width: 1249px) {
    .topbar {
      gap: 8px;
    }

    .save-state:not(.warn) {
      display: none;
    }

    .view button {
      padding: 0 10px;
    }

    /* A long project name gives way first, down to a few letters and an ellipsis. */
    .doc {
      flex-shrink: 1;
      min-width: 48px;
    }

    .name {
      max-width: 140px;
    }
  }

  @media (max-width: 1023px) {
    .topbar {
      gap: 4px;
      padding: 0 8px 0 10px;
    }

    .topbar > .divider-v,
    .divider-v.gap {
      display: none;
    }

    /* Icon only; the button is still named "Menu". */
    :global(.menu-trigger span) {
      display: none;
    }

    :global(.menu-trigger) {
      padding: 0 7px;
    }

    .view button {
      padding: 0 7px;
    }

    .name {
      max-width: 96px;
    }
  }

  :global(.ol-menu) {
    z-index: 55;
    min-width: 240px;
    padding: 6px;
    border-radius: var(--ol-radius-md);
    background: var(--ol-surface);
    border: 1px solid var(--ol-border-strong);
    box-shadow: var(--ol-shadow-pop);
    outline: none;
  }

  :global(.ol-menu-item) {
    display: flex;
    justify-content: space-between;
    gap: 16px;
    padding: 8px 10px;
    border-radius: var(--ol-radius-sm);
    cursor: pointer;
    outline: none;
  }

  :global(.ol-menu-item[data-highlighted]) {
    background: var(--ol-surface-2);
  }

  :global(.ol-menu-item[data-disabled]) {
    opacity: 0.4;
    cursor: not-allowed;
  }

  :global(.ol-menu-keys) {
    color: var(--ol-text-dim);
    font-size: var(--ol-fs-sm);
  }

  :global(.ol-menu-sep) {
    height: 1px;
    margin: 4px 0;
    background: var(--ol-border);
  }
</style>
