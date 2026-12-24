import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router';
import './index.css';
import { LivePage } from './pages/live.tsx';
import { LoginPage } from './pages/login.tsx';
import { NewRoomPage } from './pages/new-room.tsx';
import { ReportPage } from './pages/report.tsx';
import { RoomsPage } from './pages/rooms.tsx';

createRoot(document.getElementById('root') as HTMLElement).render(
  <StrictMode>
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<LoginPage />} />
        <Route path="/rooms" element={<RoomsPage />} />
        <Route path="/rooms/new" element={<NewRoomPage />} />
        <Route path="/rooms/:code" element={<LivePage />} />
        <Route path="/report/:roomId" element={<ReportPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  </StrictMode>,
);
