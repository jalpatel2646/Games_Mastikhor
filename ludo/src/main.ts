import './styles.css';
import { mountLudoGame } from './mount.ts';

const root = document.getElementById('app');
if (!root) {
  throw new Error('Missing #app root container');
}

mountLudoGame(root);
