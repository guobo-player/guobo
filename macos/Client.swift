import SwiftUI
import AVKit

private let accent = Color(red: 0.33, green: 0.89, blue: 0.71)

@main struct DesktopClient: App {
    @State private var updates = UpdateCheck()
    @AppStorage("automaticallyCheckUpdates") private var automatic = true

    var body: some Scene {
        Window("果播 " + (Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? ""), id: "player") {
            ClientView(updates: updates)
                .task(id: automatic) {
                    if automatic { await updates.check() }
                    else if !updates.manual { updates.version = nil }
                }
                .onReceive(NotificationCenter.default.publisher(for: NSApplication.didBecomeActiveNotification)) { _ in
                    if automatic { Task { await updates.check() } }
                }
                .preferredColorScheme(.dark)
                .tint(accent)
                .frame(minWidth: 875, minHeight: 570)
        }
        .defaultSize(width: 1140, height: 720)
        .commands {
            CommandGroup(after: .appInfo) {
                Toggle("自动检查更新", isOn: $automatic)
                Button(updates.checking ? "正在检查更新…" : "检查更新…") {
                    Task { await updates.check(manual: true) }
                }.disabled(updates.checking)
            }
        }
    }
}

struct ClientView: View {
    let updates: UpdateCheck
    @State private var model = PlayerModel()
    @State private var confirmAge = false
    @State private var confirmed = false
    @State private var showGenres = false
    @FocusState private var typing: Bool

    var body: some View {
        @Bindable var model = model
        HStack(spacing: 0) {
            VStack(spacing: 14) {
                HStack {
                    TextField("搜索片名或粘贴视频链接", text: $model.keyword)
                        .textFieldStyle(.roundedBorder).controlSize(.large)
                        .focused($typing).onSubmit(model.submit)
                        .help("搜索时将关键词发送给剧库。粘贴的播放地址直接在本机打开。")
                    Button(action: model.submit) { Image(systemName: "arrow.right") }
                        .controlSize(.large).help("搜索或播放")
                }
                HStack {
                    Button("大众剧场") { model.switchScope("general") }
                        .foregroundStyle(model.scope == "general" ? accent : .secondary)
                    Button("18+ 专区") {
                        if confirmed { model.switchScope("adult") } else { confirmAge = true }
                    }.foregroundStyle(model.scope == "adult" ? accent : .secondary)
                    Spacer()
                    if model.genres.count > 10 {
                        Button { showGenres.toggle() } label: {
                            HStack(spacing: 3) {
                                Text("更多题材")
                                Image(systemName: "chevron.down").font(.caption)
                            }
                        }
                        .foregroundStyle(accent)
                        .popover(isPresented: $showGenres) { allGenres }
                    }
                    Button { model.load(page: model.page) } label: {
                        Image(systemName: "arrow.clockwise")
                    }.help("刷新剧库")
                }.buttonStyle(.plain)
                if !model.genres.isEmpty {
                    let quick = model.genres.prefix(10)
                    LazyVGrid(columns: genreColumns, spacing: 6) {
                        genreButton("")
                        ForEach(quick, id: \.self) { genreButton($0) }
                        if !model.genre.isEmpty, !quick.contains(model.genre) {
                            genreButton(model.genre)
                        }
                    }
                }
                sidebar
                if model.pages > 1 {
                    HStack {
                        Button("上一页") { model.load(page: model.page - 1) }.disabled(model.page == 1)
                        Spacer()
                        Text("\(model.page) / \(model.pages)").monospacedDigit().foregroundStyle(.secondary)
                        Spacer()
                        Button("下一页") { model.load(page: model.page + 1) }.disabled(model.page == model.pages)
                    }
                }
                UpdateNotice(updates: updates, player: model.player)
            }
            .padding(.horizontal, 11).padding(.vertical, 14)
            .frame(width: 342).background(Color(red: 0.065, green: 0.075, blue: 0.09))
            Divider()
            VStack(alignment: .leading, spacing: 16) {
                HStack(spacing: 10) {
                    Text(model.selection?.title ?? model.direct?.host ?? "果播")
                        .font(.title2.bold()).lineLimit(1)
                    if model.number > 0 { Text("第 \(model.number) 集").foregroundStyle(.secondary) }
                    Spacer()
                    if !model.format.isEmpty {
                        Text(model.format).font(.caption.bold()).foregroundStyle(accent)
                            .padding(.horizontal, 8).padding(.vertical, 4)
                            .background(accent.opacity(0.12), in: Capsule())
                    }
                }
                ZStack {
                    Color.black
                    if model.selection != nil || model.direct != nil {
                        Video(player: model.player)
                    }
                    if model.loading { ProgressView("正在加载…") }
                    else if !model.playbackError.isEmpty {
                        VStack(spacing: 12) {
                            Text(model.playbackError)
                            Button("重试", action: model.retry)
                        }
                    } else if model.selection == nil && model.direct == nil {
                        VStack(spacing: 16) {
                            if let icon = NSImage(named: "kuaibo") {
                                Image(nsImage: icon)
                                    .resizable().frame(width: 72, height: 72).accessibilityHidden(true)
                            }
                            Text("选择剧集开始播放").font(.title2.bold())
                            Text("也可以在左侧粘贴 MP4 或 M3U8 地址").foregroundStyle(.secondary)
                            Button("输入播放地址") { typing = true }.controlSize(.large)
                        }
                    }
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .clipShape(RoundedRectangle(cornerRadius: 10))
                if let work = model.selection { episodeBar(work) }
            }.padding(20).background(Color(white: 0.065))
        }
        .onAppear { model.load(page: 1) }
        .onDisappear { model.stop() }
        .onReceive(NotificationCenter.default.publisher(for: .AVPlayerItemDidPlayToEndTime)) { note in
            if let item = note.object as? AVPlayerItem { model.advanceAfterEnd(item) }
        }
        .onReceive(NotificationCenter.default.publisher(for: .AVPlayerItemFailedToPlayToEndTime)) { note in
            if let item = note.object as? AVPlayerItem, item === model.player.currentItem {
                model.playbackFailed(item, error: note.userInfo?[AVPlayerItemFailedToPlayToEndTimeErrorKey] as? Error,
                                     message: "播放中断，请重试或切换线路")
            }
        }
        .alert("此分区仅限年满 18 岁的用户", isPresented: $confirmAge) {
            Button("返回", role: .cancel) {}
            Button("我已满 18 岁") { confirmed = true; model.switchScope("adult") }
        }
    }

    private let genreColumns = [GridItem(.adaptive(minimum: 74), spacing: 6)]

    private func genreButton(_ genre: String) -> some View {
        let selected = model.genre == genre
        return Button {
            showGenres = false
            typing = false
            model.selectGenre(genre)
        } label: {
            Text(genre.isEmpty ? "全部" : genre)
                .font(.system(size: 12, weight: selected ? .semibold : .regular))
                .lineLimit(1).minimumScaleFactor(0.8)
                .padding(.horizontal, 5).frame(maxWidth: .infinity, minHeight: 26)
                .foregroundStyle(selected ? accent : Color(white: 0.82))
                .background(selected ? accent.opacity(0.14) : Color.white.opacity(0.07), in: Capsule())
                .contentShape(Capsule())
        }
        .buttonStyle(.plain)
        .help(genre.isEmpty ? "全部题材" : genre)
        .accessibilityAddTraits(selected ? .isSelected : [])
    }

    private var allGenres: some View {
        VStack(spacing: 12) {
            HStack {
                Text("全部题材").font(.headline)
                Text("\(model.genres.count)").foregroundStyle(.secondary)
                Spacer()
                Button("收起") { showGenres = false }.buttonStyle(.plain).foregroundStyle(accent)
            }
            ScrollViewReader { reader in
                ScrollView {
                    LazyVGrid(columns: genreColumns, spacing: 8) {
                        genreButton("")
                        ForEach(model.genres, id: \.self) { genreButton($0) }
                    }
                }
                .onAppear {
                    if !model.genre.isEmpty { reader.scrollTo(model.genre, anchor: .center) }
                }
            }
        }
        .frame(width: 420, height: 344).padding(16)
    }

    @ViewBuilder private var sidebar: some View {
        if model.searching || !model.catalogError.isEmpty || model.results.isEmpty {
            VStack {
                if model.searching { ProgressView() }
                else {
                    Text(model.catalogError.isEmpty ? "未找到匹配的剧集" : model.catalogError)
                        .foregroundStyle(.secondary).multilineTextAlignment(.center)
                    Button("返回剧库") { model.switchScope(model.scope) }
                }
            }.frame(maxWidth: .infinity, maxHeight: .infinity)
        } else {
            ScrollView {
                LazyVGrid(columns: Array(repeating: GridItem(.flexible(minimum: 0), spacing: 9,
                                                              alignment: .top), count: 3), spacing: 18) {
                    ForEach(model.results) { item in
                        Button { typing = false; model.choose(item) } label: {
                            CoverCard(item: item, selected: model.selection?.id == item.id)
                        }
                        .buttonStyle(.plain)
                        .help(item.title)
                        .accessibilityLabel(item.title + "，" + item.remark)
                    }
                }.padding(.vertical, 2)
            }
            .id(model.page)
        }
    }

    private func episodeBar(_ work: Work) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack {
                Text("选集").font(.headline)
                Text("共 \(model.episodes.count) 集").foregroundStyle(.secondary)
                Spacer()
                if let lines = work.lines, lines.indices.contains(model.line - 1),
                   lines.dropFirst().contains(where: { model.number == 1 || $0.firstOnly != true }) || model.hasBackup {
                    Menu(model.backup ? "备用线路" : lines[model.line - 1].name) {
                        ForEach(lines.indices.filter { model.number == 1 || lines[$0].firstOnly != true }, id: \.self) { i in
                            Button(lines[i].name) { model.choose(work, episode: model.number, source: i + 1) }
                        }
                        if model.hasBackup {
                            Button("备用线路") { model.choose(work, episode: model.number, alternate: true) }
                        }
                    }.fixedSize()
                }
            }
            ScrollView(.horizontal) {
                HStack {
                    ForEach(model.episodes, id: \.number) { ep in
                        let selected = model.number == ep.number
                        Button {
                            if !selected { model.choose(work, episode: ep.number, source: model.line) }
                        } label: {
                            Text(ep.name).fontWeight(selected ? .semibold : .regular)
                                .padding(.horizontal, 14).padding(.vertical, 8)
                                .foregroundStyle(selected ? Color.black : .white)
                                .background(selected ? accent : Color.white.opacity(0.09), in: Capsule())
                        }.buttonStyle(.plain).accessibilityAddTraits(selected ? .isSelected : [])
                    }
                }.padding(.bottom, 5)
            }
        }
    }
}

private struct CoverCard: View {
    let item: Work
    let selected: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: 5) {
            Color.white.opacity(0.06)
                .aspectRatio(2.0 / 3.0, contentMode: .fit)
                .overlay {
                    GeometryReader { box in
                        AsyncImage(url: item.coverURL) { phase in
                            if let image = phase.image {
                                image.resizable().scaledToFill()
                            } else {
                                Image(systemName: "film").foregroundStyle(.secondary)
                            }
                        }
                        .frame(width: box.size.width, height: box.size.height)
                        .clipped()
                    }
                }
                .overlay(alignment: .bottomTrailing) {
                    Text(item.remark).font(.system(size: 10, weight: .medium)).lineLimit(1)
                        .foregroundStyle(.white).padding(.horizontal, 5).padding(.vertical, 3)
                        .background(.black.opacity(0.66), in: RoundedRectangle(cornerRadius: 4))
                        .padding(5)
                }
                .clipShape(RoundedRectangle(cornerRadius: 7))
                .overlay {
                    if selected {
                        RoundedRectangle(cornerRadius: 7).strokeBorder(accent, lineWidth: 2)
                    }
                }
            Text(item.title).font(.system(size: 12, weight: .semibold))
                .foregroundStyle(selected ? accent : .white).lineLimit(1)
            Text(item.category.isEmpty ? " " : item.category)
                .font(.system(size: 10)).lineLimit(1)
                .foregroundStyle(Color(white: 0.66))
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .contentShape(Rectangle())
    }
}
