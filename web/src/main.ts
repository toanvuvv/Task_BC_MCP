import { createApp } from 'vue';
import { createRouter, createWebHistory } from 'vue-router';
import App from './App.vue';
import './style.css';

const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', component: () => import('./views/Overview.vue') },
    { path: '/done', component: () => import('./views/Done.vue') },
    { path: '/projects', component: () => import('./views/Projects.vue') },
    { path: '/projects/:id(\\d+)', component: () => import('./views/ProjectDetail.vue') },
    { path: '/tasks', component: () => import('./views/Board.vue') },
    { path: '/dashboard', component: () => import('./views/Dashboard.vue') },
    { path: '/settings', component: () => import('./views/Settings.vue') },
    { path: '/:rest(.*)', redirect: '/' },
  ],
});
createApp(App).use(router).mount('#app');
