<template>
  <main class="card" style="--accent: #205741; --rule: 2px">
    <header>
      <slot name="header"><h1>Reading list</h1></slot>
      <slot name="actions">
        <button type="button" aria-pressed="false" disabled>Unread only</button>
      </slot>
    </header>
    <slot />
  </main>
</template>
