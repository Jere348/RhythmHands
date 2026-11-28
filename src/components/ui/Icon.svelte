<script module lang="ts">
  import IconPlay from "~icons/carbon/play-filled-alt";
  import IconWave from "~icons/carbon/waveform";
  import IconSliders from "~icons/carbon/settings-adjust";
  import IconPower from "~icons/carbon/power";
  import IconBack from "~icons/carbon/arrow-left";
  import IconChevronUp from "~icons/carbon/chevron-up";
  import IconChevronDown from "~icons/carbon/chevron-down";
  import IconVolume from "~icons/carbon/volume-up";
  import IconMute from "~icons/carbon/volume-mute";
  import IconCamPc from "~icons/carbon/screen";
  import IconCamPhone from "~icons/carbon/mobile";
  import IconTorch from "~icons/carbon/flash";
  import IconRefresh from "~icons/carbon/renew";
  import IconMelody from "~icons/carbon/music";
  import IconLanes from "~icons/carbon/column";
  import IconRetry from "~icons/carbon/restart";
  import IconDisc from "~icons/carbon/recording";
  import IconError from "~icons/carbon/error";
  import IconHelp from "~icons/carbon/help";

  const icons = {
    play: IconPlay,
    wave: IconWave,
    sliders: IconSliders,
    power: IconPower,
    back: IconBack,
    "chevron-up": IconChevronUp,
    "chevron-down": IconChevronDown,
    volume: IconVolume,
    mute: IconMute,
    "cam-pc": IconCamPc,
    "cam-phone": IconCamPhone,
    torch: IconTorch,
    refresh: IconRefresh,
    melody: IconMelody,
    lanes: IconLanes,
    retry: IconRetry,
    disc: IconDisc,
    error: IconError,
    help: IconHelp,
  };

  export type IconName = keyof typeof icons;
</script>

<script lang="ts">
  interface Props {
    name?: IconName;
    size?: number;
    class?: string;
  }

  let { name = "play", size = 18, class: className = "" }: Props = $props();

  const Glyph = $derived(icons[name]);
</script>

<Glyph
  class="ui-icon {className}"
  width={size}
  height={size}
  aria-hidden="true"
/>

<style>
  :global(.ui-icon) {
    flex-shrink: 0;
    display: block;
  }
</style>
