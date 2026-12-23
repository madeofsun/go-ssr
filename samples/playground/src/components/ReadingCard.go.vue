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

<style scoped>
main {
  max-width: 40rem;
  margin: 10vh auto;
  padding: 0 1.25rem;
}
header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
}
:slotted(ul) {
  padding: 0;
  margin: 0;
  border-top: var(--rule) solid;
}
</style>
