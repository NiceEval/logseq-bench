;; Adapted 2026-12-28 for the Logseq Bench read-only viewer.
;; Logseq contributors, GNU AGPL v3. Pinned upstream:
;; https://github.com/logseq/logseq/blob/afc15c674e3b2f52ccd53c3014f44159f0d35a16/src/main/frontend/extensions/graph/pixi/logic.cljs
;; Keep graph geometry and label selection, omit the Pixi/Electron lifecycle,
;; tag grid and >2500-node fast path. The all-pages path uses upstream cluster
;; forces with section centers from the viewer. Input is an array of page objects.
(ns logseq-layout (:require ["d3-force" :as d3-force] [clojure.string :as string]))
(defn node-source-id
  [node]
  (or (:source-id node) (:id node)))
(defn- node-priority
  [pinned-node-ids node]
  [(if (contains? pinned-node-ids (:id node)) 0 1)
   (if (= "tag" (:kind node)) 0 1)
   (- (or (:degree node) 0))
   (str (or (node-source-id node) ""))])

(defn- visible-node?
  [node {:keys [min-x min-y max-x max-y]}]
  (and (string? (:label node))
       (not (string/blank? (:label node)))
       (<= min-x (:x node) max-x)
       (<= min-y (:y node) max-y)))

(defn- occupancy-key
  [node {:keys [scale x y]} screen-cell-width screen-cell-height]
  (let [screen-x (+ (* (:x node) scale) x)
        screen-y (+ (* (:y node) scale) y)
        cx (js/Math.floor (/ screen-x screen-cell-width))
        cy (js/Math.floor (/ screen-y screen-cell-height))]
    (str cx ":" cy)))

(defn select-label-node-ids
  [nodes {:keys [viewport transform screen-cell-width screen-cell-height max-labels pinned-node-ids]
          :or {screen-cell-width 132
               screen-cell-height 24
               max-labels 180}}]
  (let [pinned-node-ids (set pinned-node-ids)]
    (loop [remaining (sort-by (partial node-priority pinned-node-ids)
                              (filter #(visible-node? % viewport) nodes))
         occupied #{}
         selected []]
    (if (or (empty? remaining)
            (>= (count selected) max-labels))
      selected
      (let [node (first remaining)
            k (occupancy-key node transform screen-cell-width screen-cell-height)]
        (if (contains? occupied k)
          (recur (rest remaining) occupied selected)
          (recur (rest remaining)
                 (conj occupied k)
                 (conj selected (:id node)))))))))
(defn label-display-text
  [label hovered?]
  (let [label (or label "")
        max-prefix-length (if hovered? 96 19)]
    (if (> (count label) max-prefix-length)
      (str (subs label 0 max-prefix-length) "...")
      label)))
(defn- normalize-view-mode
  [view-mode]
  (case view-mode
    :all-pages :all-pages
    :page :page
    :tags-and-objects))
(def tag-view-non-tag-radius 4.2)

(defn- node-radius
  ([kind degree]
   (node-radius kind degree false false))
  ([kind degree grid-object?]
   (node-radius kind degree grid-object? false))
  ([kind degree grid-object? tags-view?]
   (let [base (case kind
                "tag" 7.4
                "object" 4.4
                "journal" 4.4
                3.8)
         radius (+ base (min (if (= kind "tag") 15.0 12.0)
                             (* (if (= kind "tag") 4.1 3.4)
                                (js/Math.sqrt (double degree)))))]
     (if (and tags-view?
              (not= "tag" kind))
       tag-view-non-tag-radius
       (if grid-object?
         (-> radius
             (min 5.8)
             (max 3.2))
         radius)))))
(defn- simulation-node
  [node degree idx]
  (let [d (get degree (node-source-id node) 0)
        result #js {:id (:id node)
                    :idx idx
                    :kind (:kind node)
                    :degree d
                    :radius (or (:radius node)
                                (node-radius (:kind node) d))}]
    (when (number? (:x node))
      (set! (.-x ^js result) (:x node)))
    (when (number? (:y node))
      (set! (.-y ^js result) (:y node)))
    (when (:root? node)
      (set! (.-fx ^js result) 0)
      (set! (.-fy ^js result) 0))
    result))

(defn- simulation-link
  [{:keys [source target]}]
  #js {:source source
       :target target})

(def large-graph-fast-layout-threshold 10000)
(defn- link-distance
  [view-mode value]
  (if (number? value)
    value
    (case view-mode
      :tags-and-objects 58
      :page 118
      82)))

(defn- charge-strength
  [view-mode]
  (case view-mode
    :tags-and-objects -95
    :page -180
    -140))

(defn- y-strength
  [view-mode]
  (if (= view-mode :tags-and-objects) 0.018 0.0))

(defn layout-tick-count
  [node-count view-mode]
  (let [view-mode (normalize-view-mode view-mode)]
    (cond
      (<= node-count 120)
      160

      (<= node-count 400)
      (if (= view-mode :tags-and-objects) 130 110)

      (<= node-count 900)
      (if (= view-mode :tags-and-objects) 110 90)

      (and (= view-mode :tags-and-objects)
           (< node-count large-graph-fast-layout-threshold))
      3

      :else
      (if (= view-mode :tags-and-objects) 90 70))))
(defn layout [nodes links view-mode degree]
  (let [opts {}
        grid-layout? false
        simulation-nodes (into-array (map-indexed #(simulation-node %2 degree %1) nodes))
        simulation-links (into-array (map simulation-link links))
        link-force (-> (d3-force/forceLink simulation-links)
                       (.id (fn [^js node] (.-id node)))
                       (.distance (link-distance view-mode (:link-distance opts)))
                       (.strength 0.82))
        collide-force (-> (d3-force/forceCollide)
                          (.radius (fn [^js node]
                                     (+ 10 (.-radius node))))
                          (.strength 0.86)
                          (.iterations 2))
        y-force (d3-force/forceY 0)
        _ (.strength y-force (y-strength view-mode))
        simulation (cond-> (-> (d3-force/forceSimulation simulation-nodes)
                               (.force "link" link-force)
                               (.force "charge" (-> (d3-force/forceManyBody)
                                                    (.strength (charge-strength view-mode))
                                                    (.distanceMax 420)))
                               (.force "collision" collide-force)
                               (.force "y" y-force))
                     (or (not= view-mode :tags-and-objects)
                         (not grid-layout?))
                     (.force "center" (d3-force/forceCenter 0 0)))
        _ (when (= view-mode :all-pages)
            (.force simulation
                    "cluster-x"
                    (-> (d3-force/forceX
                         (fn [^js node]
                           (or (:cluster-x (nth nodes (.-idx node))) 0)))
                        (.strength 0.16)))
            (.force simulation
                    "cluster-y"
                    (-> (d3-force/forceY
                         (fn [^js node]
                           (or (:cluster-y (nth nodes (.-idx node))) 0)))
                        (.strength 0.16))))
        _ (.stop simulation)
        ticks (layout-tick-count (count nodes) view-mode)]
    (dotimes [_ ticks]
      (.tick simulation))
    simulation-nodes))
