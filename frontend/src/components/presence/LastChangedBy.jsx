import { formatDateTime } from '../../utils/dateTime';
import React, { useEffect, useState } from 'react';
import { History } from 'lucide-react';
import api from '../../services/api';
import { colourFor, initialsOf, describeAction } from '../../utils/actorIdentity';
import './presence.css';

/**
 * "Last changed by Priya · approved leave · 2 min ago" for one record. Change `refreshKey` after a
 * save to show the new entry.
 */
export default function LastChangedBy({ entityType, entityId, refreshKey }) {
  const [last, setLast] = useState(null);

  useEffect(() => {
    if (!entityType || !entityId) return undefined;
    let active = true;
    api.get('/activity-logs/last', { params: { entity_type: entityType, entity_id: entityId } })
      .then(res => { if (active) setLast(res.data?.data || null); })
      .catch(() => { if (active) setLast(null); });
    return () => { active = false; };
  }, [entityType, entityId, refreshKey]);

  if (!last) return null;
  const who = last.actor_name || 'System';
  return (
    <div className="last-changed" title={formatDateTime(last.created_at)}>
      <History size={14} />
      <span className="presence-dot presence-dot-sm" style={{ background: colourFor(who) }}>{initialsOf(who)}</span>
      <span>Last changed by <strong>{who}</strong> · {describeAction(last.action)} · {formatDateTime(last.created_at)}</span>
    </div>
  );
}
