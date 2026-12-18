'use client';

import { useSelector, useDispatch } from 'react-redux';
import { selectUser, selectUserType, clearAuth } from '../../../redux/slices/authSlice';
import { signOut } from '../../../utils/authSession';

export default function CreatorDashboard() {
  const user = useSelector(selectUser);
  const userType = useSelector(selectUserType);
  const dispatch = useDispatch();

  // Same as the other portals: the login is ended on the server too (utils/authSession.js).
  function handleLogout() {
    dispatch(clearAuth());
    signOut();
  }

  return (
    <div style={{ padding: 40, fontFamily: 'sans-serif' }}>
      <h1 style={{ color: '#0b7b7b' }}>Creator Dashboard</h1>
      <p style={{ color: '#6b7280', marginTop: 8 }}>
        Logged in as: <strong>{user?.name || user?.email || 'Creator'}</strong>
        &nbsp;·&nbsp;Role: <strong>{userType}</strong>
      </p>
      <button
        onClick={handleLogout}
        style={{
          marginTop: 24,
          padding: '10px 20px',
          background: '#0b7b7b',
          color: '#fff',
          border: 'none',
          borderRadius: 8,
          cursor: 'pointer',
          fontSize: 14,
        }}
      >
        Logout
      </button>
    </div>
  );
}
