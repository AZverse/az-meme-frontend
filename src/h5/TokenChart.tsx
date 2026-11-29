import { useEffect, useRef } from "react";
import {
  CandlestickSeries,
  ColorType,
  createChart,
  createSeriesMarkers,
  HistogramSeries,
  type IChartApi,
  type ISeriesApi,
  type ISeriesMarkersPluginApi,
  type Time,
  type UTCTimestamp,
} from "lightweight-charts";
import { price } from "../display";
import type { Candle } from "../types";

const UP = "#1ECB9B";
const DOWN = "#F04866";

export interface ChartMarker {
  /** Candle bucket start, Unix seconds. */
  time: number;
  side: "BUY" | "SELL";
}

function precision(candles: readonly Candle[]): { precision: number; minMove: number } {
  const last = Math.abs(Number(candles.at(-1)?.c ?? 0));
  if (last >= 1) return { precision: 4, minMove: 0.0001 };
  if (!last) return { precision: 8, minMove: 0.00000001 };
  // Four significant digits for sub-dollar prices, as in the price labels.
  const digits = Math.min(14, Math.max(4, 3 - Math.floor(Math.log10(last))));
  return { precision: digits, minMove: 10 ** -digits };
}

export default function TokenChart({
  candles,
  markers,
}: {
  candles: readonly Candle[];
  markers: readonly ChartMarker[];
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<{
    chart: IChartApi;
    candles: ISeriesApi<"Candlestick">;
    volume: ISeriesApi<"Histogram">;
    markers: ISeriesMarkersPluginApi<Time>;
  } | null>(null);
  const fittedRef = useRef<number | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const chart = createChart(container, {
      width: container.clientWidth || 358,
      height: container.clientHeight || 160,
      layout: {
        background: { type: ColorType.Solid, color: "transparent" },
        textColor: "#8A93A6",
        fontSize: 10,
        attributionLogo: false,
      },
      grid: { vertLines: { visible: false }, horzLines: { color: "#232934" } },
      localization: { priceFormatter: price },
      rightPriceScale: { visible: false, scaleMargins: { top: 0.08, bottom: 0.28 } },
      leftPriceScale: { visible: false },
      timeScale: { visible: false, borderVisible: false, rightOffset: 2, barSpacing: 7 },
      crosshair: { horzLine: { visible: false }, vertLine: { visible: false } },
      handleScroll: { horzTouchDrag: true, vertTouchDrag: false, mouseWheel: false },
      handleScale: { pinch: true, mouseWheel: false, axisPressedMouseMove: false },
    });
    const candleSeries = chart.addSeries(CandlestickSeries, {
      upColor: UP,
      downColor: DOWN,
      borderVisible: false,
      wickUpColor: UP,
      wickDownColor: DOWN,
      lastValueVisible: false,
      priceLineVisible: false,
    });
    const volumeSeries = chart.addSeries(HistogramSeries, {
      priceFormat: { type: "volume" },
      priceScaleId: "",
      lastValueVisible: false,
      priceLineVisible: false,
    });
    volumeSeries.priceScale().applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
    chartRef.current = {
      chart,
      candles: candleSeries,
      volume: volumeSeries,
      markers: createSeriesMarkers(candleSeries, []),
    };
    const resize = new ResizeObserver(() => {
      chart.applyOptions({ width: container.clientWidth, height: container.clientHeight || 160 });
    });
    resize.observe(container);
    return () => {
      resize.disconnect();
      chartRef.current = null;
      chart.remove();
    };
  }, []);

  useEffect(() => {
    const current = chartRef.current;
    if (!current) return;
    current.candles.applyOptions({ priceFormat: { type: "price", ...precision(candles) } });
    current.candles.setData(
      candles.map((bar) => ({
        time: bar.t as UTCTimestamp,
        open: Number(bar.o),
        high: Number(bar.h),
        low: Number(bar.l),
        close: Number(bar.c),
      })),
    );
    current.volume.setData(
      candles.map((bar) => ({
        time: bar.t as UTCTimestamp,
        value: Number(bar.quoteVolume ?? 0),
        color: Number(bar.c) >= Number(bar.o) ? "rgba(30,203,155,0.45)" : "rgba(240,72,102,0.45)",
      })),
    );
    const times = new Set(candles.map((bar) => bar.t));
    current.markers.setMarkers(
      markers
        .filter((marker) => times.has(marker.time))
        .sort((a, b) => a.time - b.time)
        .map((marker) => ({
          time: marker.time as UTCTimestamp,
          position: marker.side === "BUY" ? ("belowBar" as const) : ("aboveBar" as const),
          shape: marker.side === "BUY" ? ("arrowUp" as const) : ("arrowDown" as const),
          color: marker.side === "BUY" ? UP : DOWN,
          text: marker.side === "BUY" ? "B" : "S",
        })),
    );
    // Show the latest bars at a readable width once per series; polling keeps the user's view.
    const first = candles[0]?.t ?? null;
    if (first === fittedRef.current) return;
    fittedRef.current = first;
    if (candles.length > 48)
      current.chart
        .timeScale()
        .setVisibleLogicalRange({ from: candles.length - 48, to: candles.length + 1 });
    else current.chart.timeScale().fitContent();
  }, [candles, markers]);

  return <div ref={containerRef} className="h5-chart" data-testid="h5-token-chart" />;
}
