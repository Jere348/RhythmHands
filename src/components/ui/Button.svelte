<script lang="ts">
  import type { Snippet } from "svelte";
  import type { HTMLButtonAttributes } from "svelte/elements";
  import Icon, { type IconName } from "./Icon.svelte";

  interface Props extends Omit<HTMLButtonAttributes, "children" | "class"> {
    variant?: string;
    icon?: IconName | "";
    iconSize?: number;
    disabled?: boolean;
    id?: string;
    ariaLabel?: string;
    title?: string;
    class?: string;
    onclick?: HTMLButtonAttributes["onclick"];
    children?: Snippet;
  }

  let {
    variant = "default",
    icon = "",
    iconSize = 18,
    disabled = false,
    id = undefined,
    ariaLabel = undefined,
    title = undefined,
    class: className = "",
    onclick = undefined,
    children,
    ...restProps
  }: Props = $props();
</script>

<button
  type="button"
  {id}
  {disabled}
  aria-label={ariaLabel}
  {title}
  data-variant={variant}
  class="rh-btn {className}"
  {onclick}
  {...restProps}
>
  {#if icon}
    <Icon name={icon} size={iconSize} />
  {/if}
  {#if children}
    <span>{@render children()}</span>
  {/if}
</button>

<style>
  .rh-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: 10px;
    padding-inline: 20px;
    border: 1px solid var(--line-bright);
    background: var(--surface-dark);
    color: var(--text);
    font-family: var(--font-display);
    gap: 10px;
    font-size: 1rem;
    font-weight: bolder;
    cursor: pointer;
    transition:
      background var(--dur-fast) ease,
      border-color var(--dur-fast) ease,
      color var(--dur-fast) ease,
      filter var(--dur-fast) ease;
  }

  .rh-btn:hover:not(:disabled) {
    border-color: var(--cyan);
  }

  .rh-btn:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }
</style>
