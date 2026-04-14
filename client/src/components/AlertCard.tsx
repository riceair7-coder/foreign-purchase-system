interface Props {
  title: string;
  value: string | number;
  subtitle?: string;
  color: 'red' | 'blue' | 'green' | 'yellow';
  icon: React.ReactNode;
  onClick?: () => void;
}

const colors = {
  red: 'bg-red-50 border-red-200 text-red-700',
  blue: 'bg-blue-50 border-blue-200 text-blue-700',
  green: 'bg-green-50 border-green-200 text-green-700',
  yellow: 'bg-yellow-50 border-yellow-200 text-yellow-700',
};

export default function AlertCard({ title, value, subtitle, color, icon, onClick }: Props) {
  return (
    <div
      onClick={onClick}
      className={`rounded-lg border p-4 ${colors[color]} ${onClick ? 'cursor-pointer hover:shadow-md transition-shadow' : ''}`}
    >
      <div className="flex items-center justify-between">
        <div>
          <p className="text-sm font-medium opacity-80">{title}</p>
          <p className="text-2xl font-bold mt-1">{value}</p>
          {subtitle && <p className="text-xs opacity-60 mt-1">{subtitle}</p>}
        </div>
        <div className="opacity-40">{icon}</div>
      </div>
    </div>
  );
}
