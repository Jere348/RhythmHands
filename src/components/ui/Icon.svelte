<script>
  let { name = 'play', size = 18, class: className = '' } = $props();
</script>

<svg
  class="ui-icon {className}"
  width={size}
  height={size}
  viewBox="0 0 24 24"
  fill="none"
  aria-hidden="true"
>
  {#if name === 'play'}
    <polygon points="6,4 20,12 6,20" fill="currentColor" />
  {:else if name === 'wave'}
    <path d="M2 12h3l2.5-6 3.5 12 3.5-9 2.5 5 2-2h3" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
  {:else if name === 'sliders'}
    <line x1="4" y1="6" x2="20" y2="6" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
    <circle cx="9" cy="6" r="2" fill="currentColor" />
    <line x1="4" y1="12" x2="20" y2="12" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
    <circle cx="15" cy="12" r="2" fill="currentColor" />
    <line x1="4" y1="18" x2="20" y2="18" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
    <circle cx="11" cy="18" r="2" fill="currentColor" />
  {:else if name === 'power'}
    <line x1="12" y1="3" x2="12" y2="11" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
    <path d="M6.8 6.8a7.5 7.5 0 1 0 10.4 0" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
  {:else if name === 'back'}
    <polyline points="14,5 7,12 14,19" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" />
    <line x1="8" y1="12" x2="20" y2="12" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" />
  {:else if name === 'chevron-up'}
    <polyline points="5,15 12,8 19,15" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" />
  {:else if name === 'chevron-down'}
    <polyline points="5,9 12,16 19,9" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" />
  {:else if name === 'volume'}
    <polygon points="3,9 8,9 13,5 13,19 8,15 3,15" fill="currentColor" />
    <path d="M16.5 8.5a5 5 0 0 1 0 7" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
    <path d="M19.5 5.5a9 9 0 0 1 0 13" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
  {:else if name === 'mute'}
    <polygon points="3,9 8,9 13,5 13,19 8,15 3,15" fill="currentColor" />
    <line x1="17" y1="9" x2="22" y2="15" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
    <line x1="22" y1="9" x2="17" y2="15" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
  {:else if name === 'cam-pc'}
    <rect x="3" y="4" width="18" height="12" rx="2" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
    <line x1="8" y1="20" x2="16" y2="20" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
    <line x1="12" y1="16" x2="12" y2="20" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
    <circle cx="12" cy="10" r="2.2" stroke="currentColor" stroke-width="1.8" />
  {:else if name === 'cam-phone'}
    <rect x="6" y="2.5" width="12" height="19" rx="2.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
    <circle cx="12" cy="7.5" r="1.8" stroke="currentColor" stroke-width="1.8" />
    <line x1="10" y1="18" x2="14" y2="18" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
  {:else if name === 'torch'}
    <path d="M8 2h8l-1.5 5h-5L8 2z" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
    <rect x="9.5" y="7" width="5" height="14" rx="1" stroke="currentColor" stroke-width="1.8" />
    <line x1="12" y1="11" x2="12" y2="14" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
  {:else if name === 'refresh'}
    <path d="M20 11a8 8 0 1 0 2 5.3" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
    <polyline points="20,4 20,11 13,11" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
  {:else if name === 'melody'}
    <path d="M4 17c3 0 4-10 8-10s5 10 8 10" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
    <circle cx="4" cy="17" r="2" fill="currentColor" />
    <circle cx="20" cy="17" r="2" fill="currentColor" />
  {:else if name === 'lanes'}
    <line x1="5" y1="4" x2="5" y2="20" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
    <line x1="9.7" y1="4" x2="9.7" y2="20" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
    <line x1="14.3" y1="4" x2="14.3" y2="20" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
    <line x1="19" y1="4" x2="19" y2="20" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
  {:else if name === 'retry'}
    <path d="M4 12a8 8 0 1 1 2.4 5.7" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
    <polyline points="4,6 4,12 10,12" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
  {:else if name === 'disc'}
    <circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="1.8" />
    <circle cx="12" cy="12" r="2.5" stroke="currentColor" stroke-width="1.8" />
  {/if}
</svg>

<style>
  .ui-icon {
    flex-shrink: 0;
    display: block;
  }
</style>
