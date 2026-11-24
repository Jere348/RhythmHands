<script>
  let {
    id,
    label,
    value = 0,
    min = 0,
    max = 100,
    step = 1,
    displayValue = '',
    oninput = () => {},
  } = $props();
</script>

<div class="setting-row">
  <div class="setting-head">
    <label for={id} class="setting-name">{label}</label>
    <output for={id} class="setting-output">{displayValue || value}</output>
  </div>
  <input
    {id}
    type="range"
    {min}
    {max}
    {step}
    {value}
    oninput={(e) => oninput(Number(e.currentTarget.value))}
  />
</div>

<style>
  .setting-row {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .setting-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
  }

  .setting-name {
    font-family: var(--font-display);
    font-size: 1.15rem;
    font-weight: 700;
    letter-spacing: 0.06em;
  }

  .setting-output {
    font-family: var(--font-mono);
    font-size: 1rem;
    font-weight: 700;
    color: var(--gold);
  }

  input[type='range'] {
    -webkit-appearance: none;
    appearance: none;
    width: 100%;
    height: var(--slider-track-h);
    border-radius: var(--radius-pill);
    background: rgba(255, 255, 255, 0.16);
    outline: none;
    cursor: pointer;
  }

  input[type='range']::-webkit-slider-thumb {
    -webkit-appearance: none;
    appearance: none;
    width: var(--slider-thumb-size);
    height: var(--slider-thumb-size);
    border-radius: 50%;
    background: var(--cyan);
    border: 2px solid #ffffff;
    cursor: pointer;
    transition: transform var(--dur-fast) ease, background var(--dur-fast) ease;
  }

  input[type='range']::-webkit-slider-thumb:hover {
    transform: scale(1.16);
    background: var(--gold);
  }
</style>
