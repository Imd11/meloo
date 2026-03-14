import React from 'react';
import { createRoot } from 'react-dom/client';
import './styles/global.css';

const root = document.getElementById('root');
if (root) {
  createRoot(root).render(<div>ContentSync</div>);
}
