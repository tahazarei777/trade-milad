<template>
  <div class="app-root">
    <ChartView />
  </div>
</template>

<script setup lang="ts">
import ChartView from './views/ChartView.vue';
</script>

<style>
html, body, #app {
  margin: 0;
  padding: 0;
  height: 100%;
}
.app-root {
  height: 100vh;
  background: #131722;
}
</style>