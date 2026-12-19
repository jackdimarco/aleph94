import './styles.css';
import { mountPlayerShell } from './ui/shell';

const root = document.querySelector<HTMLElement>('#app');
if (!root) {
  throw new Error('Missing #app mount container.');
}

mountPlayerShell(root);
