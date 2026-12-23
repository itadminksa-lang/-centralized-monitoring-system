/**
 * StatusBadge Component
 * 
 * Renders status indicators using distinct icons, text badges, and shapes.
 * Adheres strictly to the requirement: "Do not rely on color alone"
 * Supports ONLY: connected, disconnected, PAPER_JAM, PAPER_OUT, DOOR_OPEN, TONER_LOW, BUSY, PRINTING, PAUSED.
 */

import React from 'react';
import {
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  FileX,
  DoorOpen,
  Droplet,
  Clock,
  Activity,
  PauseCircle,
} from 'lucide-react';
import { getStatusConfig } from '../types/monitoring.js';

interface StatusBadgeProps {
  status: string;
  size?: 'sm' | 'md' | 'lg';
  showDescriptionTooltip?: boolean;
}

export const StatusBadge: React.FC<StatusBadgeProps> = ({
  status,
  size = 'md',
}) => {
  const config = getStatusConfig(status);

  const renderIcon = (name: string, iconClass: string) => {
    switch (name) {
      case 'CheckCircle2':
        return <CheckCircle2 className={iconClass} aria-hidden="true" />;
      case 'Activity':
        return <Activity className={iconClass} aria-hidden="true" />;
      case 'Clock':
        return <Clock className={iconClass} aria-hidden="true" />;
      case 'PauseCircle':
        return <PauseCircle className={iconClass} aria-hidden="true" />;
      case 'AlertTriangle':
        return <AlertTriangle className={iconClass} aria-hidden="true" />;
      case 'FileX':
        return <FileX className={iconClass} aria-hidden="true" />;
      case 'DoorOpen':
        return <DoorOpen className={iconClass} aria-hidden="true" />;
      case 'Droplet':
        return <Droplet className={iconClass} aria-hidden="true" />;
      case 'AlertCircle':
      default:
        return <AlertCircle className={iconClass} aria-hidden="true" />;
    }
  };

  const sizeClasses = {
    sm: 'text-xs px-2 py-0.5 gap-1',
    md: 'text-xs px-2.5 py-1 gap-1.5',
    lg: 'text-sm px-3 py-1.5 gap-2 font-medium',
  }[size];

  const iconSizes = {
    sm: 'w-3 h-3',
    md: 'w-3.5 h-3.5',
    lg: 'w-4 h-4',
  }[size];

  return (
    <span
      role="status"
      aria-label={`Status: ${config.label}. ${config.description}`}
      title={config.description}
      className={`inline-flex items-center font-medium rounded-full border whitespace-nowrap transition-colors ${sizeClasses} ${config.badgeClasses}`}
    >
      {renderIcon(config.iconName, iconSizes)}
      <span>{config.label}</span>
    </span>
  );
};
