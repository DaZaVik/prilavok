"use client";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { money } from "@/lib/utils";
import type { chartData } from "@/lib/analytics";

export default function RevenueChart({
  data,
  metric,
}: {
  data: ReturnType<typeof chartData>;
  metric: "revenue" | "count";
}) {
  return (
    <div
      className="revenue-chart"
      aria-label={
        metric === "revenue" ? "Выручка по дням" : "Количество заказов по дням"
      }
    >
      <ResponsiveContainer width="100%" height="100%" minWidth={0}>
        <AreaChart
          data={data}
          margin={{ top: 12, right: 12, left: -18, bottom: 0 }}
        >
          <defs>
            <linearGradient id="revenueFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#ef7736" stopOpacity={0.17} />
              <stop offset="100%" stopColor="#ef7736" stopOpacity={0.005} />
            </linearGradient>
          </defs>
          <CartesianGrid
            strokeDasharray="4 5"
            vertical={false}
            stroke="#ebeef1"
          />
          <XAxis
            dataKey="label"
            tickLine={false}
            axisLine={false}
            tick={{ fontSize: 12, fill: "#91939c" }}
            tickMargin={16}
            minTickGap={30}
          />
          <YAxis
            tickLine={false}
            axisLine={false}
            tick={{ fontSize: 12, fill: "#91939c" }}
            tickFormatter={(v) =>
              metric === "revenue"
                ? v >= 1000
                  ? `${v / 1000} тыс.`
                  : `${v}`
                : String(v)
            }
            allowDecimals={false}
          />
          <Tooltip
            contentStyle={{
              borderRadius: 12,
              border: "1px solid #e8e8ed",
              boxShadow: "0 6px 24px #2428310c",
              fontSize: 13,
            }}
            formatter={(value, name) => [
              metric === "revenue" ? money(Number(value)) : `${value} заказов`,
              name === "previous" || name === "previousCount"
                ? "Предыдущий период"
                : "Текущий период",
            ]}
          />
          <Area
            type="monotone"
            dataKey={metric === "revenue" ? "previous" : "previousCount"}
            stroke="#cfd3db"
            strokeWidth={2}
            strokeDasharray="5 5"
            fill="transparent"
            isAnimationActive={false}
          />
          <Area
            type="monotone"
            dataKey={metric}
            stroke="#ed702d"
            strokeWidth={2.7}
            fill="url(#revenueFill)"
            activeDot={{ r: 5, stroke: "#fff", strokeWidth: 3 }}
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
