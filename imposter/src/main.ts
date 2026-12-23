import './styles.css';
import { mountImposterGame } from './ui/controller.ts';

const root = document.getElementById('app');
if (!root) throw new Error('Missing #app root element');

mountImposterGame(root);
