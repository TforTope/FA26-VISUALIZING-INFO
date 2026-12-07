async function loadData() {
  const annual = await d3.csv(
    "./data/Consumer_Price_Index_in_Denver.csv",
    row => {
      if (row.areaName !== "Denver/Boulder/Greeley" ||
          row.periodTypeDescription !== "Annual" ||
          row.period !== "0") return null;

      const year = Number(row.periodYear);
      const index = Number(row.cpi);

      if (!Number.isInteger(year) || year < 2005 || year > 2011 ||
          !Number.isFinite(index) || index <= 0) return null;

      return {
        area: row.areaName,
        frequency: row.periodTypeDescription,
        series: row.type === "1"
          ? "All items"
          : row.title.replace(/^CPI-U:\s*/, "").trim(),
        year,
        index
      };
    }
  );

  // d3.index also throws if two rows share a series and year.
  const bySeriesAndYear = d3.index(annual, d => d.series, d => d.year);

  const changes = annual.flatMap(row => {
    const previous = bySeriesAndYear.get(row.series).get(row.year - 1);
    if (!previous) return [];

    return [{
      ...row,
      annualChange: 100 * (row.index / previous.index - 1)
    }];
  });

  if (annual.length !== 70 || changes.length !== 60 ||
      bySeriesAndYear.size !== 10) {
    throw new Error("Unexpected coverage. Check the CSV and filters.");
  }

  return changes;
}

const chartDuration = 600;

function chartUpdate(selection, animate) {
  selection.interrupt("chart-update");

  return animate && !reducedMotion.matches
    ? selection.transition("chart-update")
        .duration(chartDuration)
        .ease(d3.easeCubicInOut)
    : selection;
}

function formatPercent(value) {
  return Math.abs(value) < 0.005
    ? "0.00%"
    : d3.format("+.2f")(value) + "%";
}

function renderBarChart(rows, year, selectedSeries, onSelectSeries) {
  const yearRows = rows
    .filter(d => d.year === year)
    .sort((a, b) => b.annualChange - a.annualChange);

  const width = 860;
  const height = 410;
  const margin = { top: 12, right: 50, bottom: 54, left: 190 };
  const plotBottom = height - margin.bottom;

  // Use all years to set the scale so it stays consistent when we add a year selector.
  const [lowest, highest] = d3.extent(rows, d => d.annualChange);

  const x = d3.scaleLinear()
    .domain([Math.min(0, lowest) - 2, Math.max(0, highest) + 2])
    .range([margin.left, width - margin.right])
    .nice();

  const y = d3.scaleBand()
    .domain(yearRows.map(d => d.series))
    .range([margin.top, plotBottom])
    .padding(0.25);

  const chart = d3.select("#bars");
  const previousYear = chart.attr("data-year");
  chart.attr("data-year", year);

  chart.selectAll("h2")
    .data([year])
    .join("h2")
    .text(d => `Annual price changes in ${d}`);

  const svg = chart.selectAll("svg")
    .data([null])
    .join("svg")
    .attr("viewBox", `0 0 ${width} ${height}`)
    .attr("width", "100%")
    .style("max-width", `${width}px`)
    .attr("role", "group")
    .attr("aria-label", `Annual CPI changes by category in ${year}`);

  if (previousYear === null) {
    svg.append("g")
      .attr("transform", `translate(0,${plotBottom})`)
      .call(d3.axisBottom(x).ticks(8).tickFormat(value => `${value}%`));

    svg.append("line")
      .attr("x1", x(0)).attr("x2", x(0))
      .attr("y1", margin.top).attr("y2", plotBottom)
      .attr("stroke", "#777");

    svg.append("text")
      .attr("x", (margin.left + width - margin.right) / 2)
      .attr("y", height - 12)
      .attr("text-anchor", "middle")
      .attr("font-size", 13)
      .text("Change from prior annual CPI average (%)");
  }

  const items = svg.selectAll(".category-row")
    .data(yearRows, d => d.series)
    .join(enter => {
      const item = enter.append("g").attr("class", "category-row");
      item.append("text").attr("class", "category-name");
      item.append("rect").attr("class", "change-bar");
      item.append("text").attr("class", "value-label");
      item.append("rect").attr("class", "bar-hit-area");
      return item;
    });

  items.select(".category-name")
    .attr("x", margin.left - 8)
    .attr("y", y.bandwidth() / 2)
    .attr("dy", "0.35em")
    .attr("text-anchor", "end")
    .attr("font-size", 11)
    .attr("font-weight", d => d.series === selectedSeries ? 700 : 400)
    .text(d => d.series);

  items.select(".change-bar")
    .attr("height", y.bandwidth())
    .attr("fill", d => {
      if (d.series === selectedSeries) return "#005a78";
      return d.series === "All items" ? "#5b6470" : "#9ab4bf";
    });

  items.select(".value-label")
    .attr("y", y.bandwidth() / 2)
    .attr("dy", "0.35em")
    .attr("font-size", 12);

  items.select(".bar-hit-area")
    .attr("x", 4)
    .attr("width", width - 8)
    .attr("height", y.bandwidth())
    .attr("fill", "transparent")
    .attr("tabindex", 0)
    .attr("role", "button")
    .attr("aria-label", d => `${d.series}, ${formatPercent(d.annualChange)}. View trend`)
    .attr("aria-pressed", d => d.series === selectedSeries)
    .on("click", (_event, d) => onSelectSeries(d.series))
    .on("keydown", (event, d) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        onSelectSeries(d.series);
      }
    });

  function drawValue(item, value) {
    item.attr("data-drawn-value", value);

    item.select(".change-bar")
      .attr("x", x(Math.min(0, value)))
      .attr("width", Math.abs(x(value) - x(0)));

    item.select(".value-label")
      .attr("x", x(value) + (value < 0 ? -6 : 6))
      .attr("text-anchor", value < 0 ? "end" : "start")
      .text(formatPercent(value));
  }

  // A category click changes the highlight. A year change moves the bars.
  if (previousYear === String(year)) return;

  const animate = previousYear !== null && !reducedMotion.matches;

  const movement = chartUpdate(items, animate)
    .attr("transform", d => `translate(0,${y(d.series)})`);

  if (animate) {
    movement.tween("value", function(d) {
      const item = d3.select(this);
      const from = Number(item.attr("data-drawn-value"));
      const interpolate = d3.interpolateNumber(from, d.annualChange);

      return time => drawValue(item, interpolate(time));
    });
  } else {
    items.each(function(d) {
      drawValue(d3.select(this), d.annualChange);
    });
  }
}

function renderTrendChart(rows, selectedSeries, selectedYear) {
  const chart = d3.select("#trend");
  const firstDraw = chart.select("svg").empty();
  const animate = !firstDraw && !reducedMotion.matches;

  chart.selectAll("h2")
    .data([selectedSeries])
    .join("h2")
    .attr("tabindex", -1)
    .text(series => `${series} over time`);

  const trend = rows.filter(d => d.series === selectedSeries)
    .sort((a, b) => a.year - b.year);
  const overall = rows.filter(d => d.series === "All items")
    .sort((a, b) => a.year - b.year);
  const years = trend.map(d => d.year);
  const selectedValue = trend.find(d => d.year === selectedYear).annualChange;
  const overallValue = overall.find(d => d.year === selectedYear).annualChange;

  const readout = chart.selectAll("p").data([null]).join("p");

  function drawReadout(value, reference) {
    readout
      .attr("data-drawn-value", value)
      .attr("data-drawn-reference", reference)
      .text(
        `${selectedYear} · ${selectedSeries} ${formatPercent(value)}` +
        (selectedSeries === "All items"
          ? ""
          : ` · All items ${formatPercent(reference)} (dashed line)`)
      );
  }

  if (animate) {
    chartUpdate(readout, true).tween("readout", () => {
      const value = d3.interpolateNumber(
        Number(readout.attr("data-drawn-value")), selectedValue
      );
      const reference = d3.interpolateNumber(
        Number(readout.attr("data-drawn-reference")), overallValue
      );
      return time => drawReadout(value(time), reference(time));
    });
  } else {
    chartUpdate(readout, false);
    drawReadout(selectedValue, overallValue);
  }

  const width = 860;
  const height = 300;
  const margin = { top: 20, right: 50, bottom: 38, left: 64 };
  const bottom = height - margin.bottom;

  const x = d3.scaleLinear()
    .domain(d3.extent(years))
    .range([margin.left, width - margin.right]);

  const [lowest, highest] = d3.extent(rows, d => d.annualChange);
  const y = d3.scaleLinear()
    .domain([Math.min(0, lowest), Math.max(0, highest)])
    .nice()
    .range([bottom, margin.top]);

  const svg = chart.selectAll("svg").data([null]).join("svg")
    .attr("viewBox", `0 0 ${width} ${height}`)
    .attr("width", "100%")
    .style("max-width", `${width}px`)
    .attr("role", "img")
    .attr("aria-label", `Annual CPI changes for ${selectedSeries}, 2006 to 2011`);

  if (firstDraw) {
    svg.append("g")
      .attr("transform", `translate(0,${bottom})`)
      .call(d3.axisBottom(x).tickValues(years).tickFormat(d3.format("d")));

    svg.append("g")
      .attr("transform", `translate(${margin.left},0)`)
      .call(d3.axisLeft(y).ticks(6).tickFormat(value => `${value}%`));

    svg.append("line")
      .attr("x1", margin.left).attr("x2", width - margin.right)
      .attr("y1", y(0)).attr("y2", y(0))
      .attr("stroke", "#a4afb3");
  }

  const line = d3.line()
    .x(d => x(d.year))
    .y(d => y(d.annualChange));

  const marker = svg.selectAll(".trend-year").data([selectedYear]).join("line")
    .attr("class", "trend-year")
    .attr("y1", margin.top).attr("y2", bottom)
    .attr("stroke", "#777");

  chartUpdate(marker, animate)
    .attr("x1", x(selectedYear))
    .attr("x2", x(selectedYear));

  const referencePath = svg.selectAll(".trend-reference").data([overall]).join("path")
    .attr("class", "trend-reference")
    .attr("d", line)
    .attr("fill", "none")
    .attr("stroke", "#5b6470")
    .attr("stroke-width", 2)
    .attr("stroke-dasharray", "6 4");

  chartUpdate(referencePath, animate)
    .attr("opacity", selectedSeries === "All items" ? 0 : 1);

  const categoryPath = svg.selectAll(".trend-line").data([trend]).join("path")
    .attr("class", "trend-line")
    .attr("fill", "none")
    .attr("stroke", "#005a78")
    .attr("stroke-width", 3);

  chartUpdate(categoryPath, animate).attr("d", line);

  const points = svg.selectAll("circle").data(trend, d => d.year).join("circle")
    .attr("cx", d => x(d.year))
    .attr("fill", "#005a78");

  chartUpdate(points, animate)
    .attr("cy", d => y(d.annualChange))
    .attr("r", d => d.year === selectedYear ? 6 : 3);
}

const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
const narrowLayout = window.matchMedia("(max-width: 999px)");

loadData()
  .then(rows => {
    const years = [...new Set(rows.map(d => d.year))].sort((a, b) => a - b);
    let selectedYear = 2009;
    let selectedSeries = null;
    let scrollTimer;

    const chartLayout = document.querySelector(".chart-layout");
    const trendPanel = document.querySelector("#trend-panel");
    const closeTrendButton = document.querySelector("#close-trend");

    const yearButtons = d3.select("#year-options")
      .selectAll("button")
      .data(years)
      .join("button")
      .attr("type", "button")
      .attr("class", "year-button")
      .text(year => year)
      .on("click", (_event, year) => {
        if (year === selectedYear) return;
        selectedYear = year;
        render();
      });

    function render() {
      const trendIsOpen = selectedSeries !== null;

      trendPanel.inert = !trendIsOpen;
      chartLayout.classList.toggle("trend-open", trendIsOpen);
      yearButtons.attr("aria-pressed", year => year === selectedYear);

      renderBarChart(rows, selectedYear, selectedSeries, selectSeries);

      if (trendIsOpen) {
        renderTrendChart(rows, selectedSeries, selectedYear);
      }
    }

    function selectSeries(series) {
      const wasClosed = selectedSeries === null;
      selectedSeries = series;
      render();

      document.querySelector("#trend h2")?.focus({ preventScroll: true });

      if (wasClosed && narrowLayout.matches) {
        scrollTimer = window.setTimeout(() => {
          trendPanel.scrollIntoView({ block: "nearest" });
        }, reducedMotion.matches ? 0 : 360);
      }
    }

    function closeTrend() {
      const activeSeries = selectedSeries;
      window.clearTimeout(scrollTimer);
      selectedSeries = null;
      render();

      const activeRow = d3.select("#bars")
        .selectAll(".bar-hit-area")
        .filter(d => d.series === activeSeries)
        .node();

      activeRow?.focus({ preventScroll: true });
    }

    closeTrendButton.addEventListener("click", closeTrend);

    document.addEventListener("keydown", event => {
      if (event.key === "Escape" && selectedSeries !== null) {
        closeTrend();
      }
    });

    render();
    d3.select("#status").attr("hidden", "");
  })
  .catch(error => {
    d3.select("#status")
      .attr("hidden", null)
      .text(`Could not load the visualization. ${error.message}`);

    console.error(error);
  });